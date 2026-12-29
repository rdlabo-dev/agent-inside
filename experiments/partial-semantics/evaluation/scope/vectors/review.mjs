// Audit all saved replies against the frozen inputs. Do not filter out failed trials.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { controlPlan, jobs } from './challenge.mjs';
import { projectionCases, score, trials } from './live.mjs';
import { objections } from './objections.mjs';

function read(path) {
  return readFileSync(path, 'utf8').trim().split('\n').map(JSON.parse);
}

function question(row) {
  return [row.panel, row.suite, row.id].join('/');
}

function verify(row, expected) {
  assert.equal(row.model, 'gpt-6-luna');
  assert.deepEqual(row.records, expected.records);
  assert.deepEqual(row.target, expected.target);
  if (!row.error) {
    assert.deepEqual(row.answer, JSON.parse(row.reply));
    assert.ok(row.usage);
  } else assert.equal(row.answer, undefined);
  const { exact, lost, missed, extra } = row;
  assert.deepEqual({ exact, lost, missed, extra }, score(expected, row.answer));
}

export function expand(log, plan = jobs()) {
  const pending = new Map(plan.map(job => [job.key, job]));
  const rows = [];
  for (const row of log) {
    const job = pending.get(row.key);
    assert.ok(job, 'Unknown or duplicate prompt ' + row.key);
    pending.delete(row.key);
    assert.deepEqual(row.cells, job.cells);
    verify(row, job);
    const { cells, ...result } = row;
    for (const cell of cells) rows.push({ ...cell, ...result });
  }
  assert.equal(pending.size, 0, 'Incomplete challenge log');
  return rows;
}

function pilot() {
  const key = r => question(r) + '/' + r.method;
  const pending = new Map([...trials()].map(t => [key(t), t]));
  const rows = read(new URL('luna.jsonl', import.meta.url));
  for (const row of rows) {
    const trial = pending.get(key(row));
    assert.ok(trial);
    pending.delete(key(row));
    verify(row, trial);
    row.block = 'pilot';
    row.key = trial.prompt;
  }
  assert.equal(pending.size, 0);
  return rows;
}

function cost(rows) {
  const sum = f => rows.reduce((n, r) => n + f(r), 0);
  return {
    n: rows.length,
    errors: rows.filter(r => r.error).length,
    missingUsage: rows.filter(r => !r.usage).length,
    input: sum(r => r.usage?.input_tokens ?? 0),
    cached: sum(r => r.usage?.cached_input_tokens ?? 0),
    output: sum(r => r.usage?.output_tokens ?? 0),
    ms: sum(r => r.ms),
  };
}

function outcomes(rows) {
  const count = f => rows.filter(f).length;
  return {
    ...cost(rows),
    exact: count(r => r.exact),
    lost: count(r => r.lost.length),
    extraInput: count(r => r.records.some(x => !r.target.includes(x))),
    missed: count(r => r.missed.length),
    extraOutput: count(r => r.extra.length),
    unknowns: count(r => !r.target.length),
    correctUnknowns: count(r => !r.target.length && r.exact),
  };
}

export function compare(rows, baseline = 'directLinks') {
  const groups = Map.groupBy(rows, r => r.method);
  const reference = new Map(groups.get(baseline).map(r => [question(r), r]));
  const results = {};
  for (const [method, group] of groups) {
    const pair = { wins: 0, losses: 0, bothRight: 0, bothWrong: 0, same: 0, sameWins: 0, sameLosses: 0 };
    for (const row of group) {
      const ref = reference.get(question(row));
      const same = ref.key === row.key;
      if (same) pair.same++;
      if (ref.exact && !row.exact) {
        pair.wins++;
        if (same) pair.sameWins++;
      } else if (!ref.exact && row.exact) {
        pair.losses++;
        if (same) pair.sameLosses++;
      } else if (ref.exact) pair.bothRight++;
      else pair.bothWrong++;
    }
    results[method] = { ...outcomes(group), ...(method === baseline ? {} : { pair }) };
  }
  return results;
}

function leaveOut(rows) {
  const source = new Map();
  for (const example of [...projectionCases(), ...objections()]) {
    source.set(question(example), JSON.stringify(example.input.items.map(item => item.text)));
  }
  const family = r => source.get(question(r));
  return [...Map.groupBy(rows, family)].map(([key, omitted]) => {
    const rest = rows.filter(r => family(r) !== key);
    const { wins, losses } = compare(rest).full.pair;
    return { omitted: [...new Set(omitted.map(question))], wins, losses };
  });
}

export function report(log) {
  const result = { physical: cost(log) };
  for (const [block, rows] of Map.groupBy([...pilot(), ...expand(log)], r => r.block)) {
    result[block] = {
      all: compare(rows),
      V3: compare(rows.filter(r => r.suite === 'V3')),
      V4: compare(rows.filter(r => r.suite === 'V4')),
      leaveOut: leaveOut(rows),
    };
  }
  return result;
}

export function controlledRows(log, supplement) {
  const { all, additional } = controlPlan();
  expand(log);
  expand(supplement, additional);
  const replies = new Map([...log, ...supplement].map(r => [r.key, r]));
  return expand(
    all.map(({ key, cells }) => ({ ...replies.get(key), cells })),
    all,
  );
}

export function controls(log, supplement) {
  const rows = controlledRows(log, supplement);
  return {
    additional: cost(supplement),
    vsFull: compare(rows, 'full'),
    vsDirectFirst: compare(rows, 'directFirst'),
    vsNearest: compare(rows, 'nearestLinks'),
    V3: compare(
      rows.filter(r => r.suite === 'V3'),
      'full',
    ),
    V4: compare(
      rows.filter(r => r.suite === 'V4'),
      'full',
    ),
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [, , action, path, extra] = process.argv;
  const log = read(path ?? new URL('challenge.jsonl', import.meta.url));
  if (action === 'controls' || action === 'control-audit') {
    const supplement = read(extra ?? new URL('controls.jsonl', import.meta.url));
    if (action === 'controls') console.log(JSON.stringify(controls(log, supplement), null, 2));
    else for (const row of controlledRows(log, supplement)) console.log(JSON.stringify(row));
  } else if (action === 'audit') {
    for (const row of [...pilot(), ...expand(log)]) console.log(JSON.stringify(row));
  } else console.log(JSON.stringify(report(log), null, 2));
}
