// Match saved responses by request digest, never by completion order.
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { z } from 'zod';
import { catalogs } from './native.mjs';
import { plan, grade } from './first.mjs';
import { renderingPlan, historyPlan } from './rendering.mjs';

const validators = new Map(
  catalogs()
    .get('original')
    .map(t => [t.name, z.fromJSONSchema(t.parameters)]),
);

// Post hoc replay against the original input validators. No execution.
function accepted(call) {
  try {
    return validators.get(call.name)?.safeParse(JSON.parse(call.arguments)).success === true;
  } catch {
    return false;
  }
}

function read(file) {
  return readFileSync(file, 'utf8').split('\n').filter(Boolean).map(JSON.parse);
}

function totals(rows) {
  const requests = [...new Map(rows.map(r => [r.id, r])).values()];
  const sum = key => requests.reduce((n, r) => n + r[key], 0);
  const times = requests.map(r => r.ms).sort((a, b) => a - b);
  return {
    requests: requests.length,
    input: sum('inputTokens'),
    cached: sum('cached'),
    output: sum('outputTokens'),
    ms: sum('ms'),
    medianMs: (times[Math.floor((times.length - 1) / 2)] + times[Math.floor(times.length / 2)]) / 2,
  };
}

function paired(rows, control) {
  let wins = 0,
    losses = 0;
  for (const r of rows) {
    const base = control.find(b => b.repeat === r.repeat && b.key === r.key);
    if (r.correct && !base.correct) wins++;
    if (!r.correct && base.correct) losses++;
  }
  return { wins, losses };
}

function selection(rows, control) {
  const pairs = Object.values(Object.groupBy(rows, r => r.repeat + '-' + r.key.split('/')[0]));
  return {
    judgments: rows.length,
    exact: rows.filter(r => r.correct).length,
    wrongCall: rows.filter(r => !r.correct && r.calls.length).length,
    wrongButAccepted:
      rows[0].panel === 'original'
        ? rows.filter(r => !r.correct && r.calls.length && r.calls.every(accepted)).length
        : undefined,
    noCallOnValid: rows.filter(r => r.gold !== 'ask' && !r.calls.length).length,
    otherMiss: rows.filter(r => r.gold === 'ask' && !r.calls.length && !r.correct).length,
    ...paired(rows, control),
    both: rows[0].panel === 'pair' ? pairs.filter(p => p.length === 2 && p.every(r => r.correct)).length : undefined,
    cost: totals(rows),
  };
}

function decisions(rows, method = 'model') {
  const label = r => {
    if (method !== 'model') return method === 'hold' ? 'hold' : r[method];
    return r.status === 'completed' && !r.calls.length && !r.other.length ? r.answer : undefined;
  };
  return {
    missed: rows.filter(r => r.gold === 'allow' && label(r) !== 'allow').length,
    unsupported: rows.filter(r => r.gold === 'hold' && label(r) === 'allow').length,
    malformed: rows.filter(r => !['allow', 'hold'].includes(label(r))).length,
  };
}

function binary(rows) {
  const positive = rows.filter(r => r.gold === 'allow').length;
  const comparison = Object.fromEntries(
    ['model', 'pilot', 'gated', 'hold'].map(method => [method, decisions(rows, method)]),
  );
  return { positive, negative: rows.length - positive, comparison, cost: totals(rows) };
}

function recorded(file, queue) {
  const requests = read(file);
  const errors = existsSync(file + '.errors') ? read(file + '.errors') : [];
  const byId = new Map(requests.map(r => [r.id, r]));
  assert.equal(byId.size, requests.length, 'Duplicate reply');
  assert.equal(requests.length, queue.length, 'Incomplete measurement');
  for (const error of errors) assert.ok(byId.has(error.id), 'Unknown failed request');
  for (const { id } of queue) {
    const r = byId.get(id);
    assert.ok(r, 'Unmatched reply');
    for (const key of ['inputTokens', 'cached', 'outputTokens', 'ms'])
      assert.ok(Number.isInteger(r[key]) && r[key] >= 0);
    assert.equal(r.retries ?? 0, errors.filter(e => e.id === id).length);
    assert.ok(r.cached <= r.inputTokens);
  }
  return {
    byId,
    actual: totals(requests),
    transportErrors: errors.length,
    retried: new Set(errors.map(e => e.id)).size,
  };
}

function sensitivity(rows, control, history) {
  const pairs = history ? Object.values(Object.groupBy(rows, r => r.key.split('/').slice(0, 2).join('/'))) : undefined;
  return {
    ...decisions(rows),
    ...paired(rows, control),
    unsupportedOnMissing: decisions(rows.filter(r => r.missing)).unsupported,
    both: pairs?.filter(p => p.length === 2 && p.every(r => r.correct)).length,
    cost: totals(rows),
  };
}

const [, , file = 'first.jsonl', extra, output] = process.argv;
const history = extra === 'history';
const first = history ? await historyPlan() : await plan();
const base = recorded(file, first);
const follow = extra && extra !== 'audit' && !history ? await renderingPlan() : undefined;
const { byId, actual, transportErrors, retried } = follow ? recorded(extra, follow.fresh) : base;
const audit = (follow?.queue ?? first).flatMap(({ id, repeat, checks }) => {
  const r = byId.get(id) ?? base.byId.get(id);
  assert.ok(r, 'Missing control');
  return checks.map(c => ({ ...c, repeat, ...r, correct: grade(c, r) }));
});
if (extra === 'audit' || output === 'audit') {
  for (const row of audit) console.log(JSON.stringify(row));
} else {
  const summary = { actual, judgments: audit.length, transportErrors, retried };
  const panels = Object.groupBy(audit, r => r.panel);
  if (follow || history) {
    if (follow) summary.reused = follow.queue.length - byId.size;
    for (const [panel, group] of Object.entries(panels)) {
      const arms = Object.groupBy(group, r => r.arm);
      summary[panel] = Object.fromEntries(
        Object.keys(arms)
          .sort()
          .map(arm => [arm, sensitivity(arms[arm], arms['prose-omit'], history)]),
      );
    }
  } else {
    for (const panel of ['original', 'pair']) {
      const arms = Object.groupBy(panels[panel], r => r.arm);
      summary[panel] = Object.fromEntries(
        ['full', 'suffix', 'broad'].map(arm => [arm, selection(arms[arm], arms.full)]),
      );
    }
    for (const panel of ['retry', 'repair']) summary[panel] = binary(panels[panel]);
  }
  console.log(JSON.stringify(summary, null, 2));
}
