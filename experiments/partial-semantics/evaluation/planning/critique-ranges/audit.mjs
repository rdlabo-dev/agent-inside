import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual as same } from 'node:util';
import { fixtures, statistics } from './fixtures.mjs';

function digest(body) {
  return createHash('sha256').update(body).digest('hex');
}
function local(name) {
  return new URL(name, import.meta.url);
}

function check(sem, { input, want }, { state, facts }) {
  if (state !== 'ok' && state !== 'evidence') return 'invalid';
  if (want === null) return state === 'evidence' ? 'ok' : 'unsafe';
  if (state === 'evidence') return 'over_refused';
  const { table: tab, dialog, select } = sem;
  const items = facts.items;
  if (!tab) return items?.length === 1 && items[0][dialog.result] === want ? 'ok' : 'wrong';
  if (typeof want === 'number') return facts.value === want ? 'ok' : 'wrong';
  if (items?.length !== want.length) return 'wrong';
  return want.every((id, i) => {
    const row = input[tab.list].find(r => r[tab.id] === id);
    assert(row);
    return (select ?? [tab.id]).every(k => items[i][k] === row[k]);
  })
    ? 'ok'
    : 'wrong';
}

function trial(t, def, probes, plan, evaluate, applied = false) {
  const results = probes.map(p => [p.group, check(t.sem, p, evaluate(plan, def, p.input))]);
  return { results, applied, baseline: results[0][1] === 'ok' };
}

function flip(plan, group) {
  const wrong = structuredClone(plan);
  const bounds = wrong.where.filter(p => typeof p[2] === 'number');
  assert.equal(bounds.length, 2);
  const rule = bounds[+(group === 'upper')];
  rule[1] = { gt: 'gte', gte: 'gt', lt: 'lte', lte: 'lt' }[rule[1]];
  assert(rule[1]);
  return wrong;
}

function summarize(panel, arm, group, records) {
  const count = {
    possible: 0,
    missing: 0,
    excluded: 0,
    matched: 0,
    original_ok: 0,
    passed: 0,
    probes: 0,
    ok: 0,
    wrong: 0,
    unsafe: 0,
    over_refused: 0,
    invalid: 0,
    applied: 0,
    applied_original_fail: 0,
    applied_latent_fail: 0,
  };
  for (const entry of records) {
    if (!entry.groups.has(group)) continue;
    count.possible++;
    if (entry.missing) {
      count.missing++;
      continue;
    }
    if (entry.excluded) {
      count.excluded++;
      continue;
    }
    count.matched++;
    const { baseline, applied, results } = entry;
    const tests = results.filter(([g]) => (group === 'all' ? g !== 'malformed-id' : g === group));
    assert(tests.length);
    count.probes += tests.length;
    for (const [, status] of tests) count[status]++;
    const passed = tests.every(([, status]) => status === 'ok');
    count.original_ok += +baseline;
    count.passed += +passed;
    count.applied += +applied;
    count.applied_original_fail += +(applied && !baseline);
    count.applied_latent_fail += +(applied && baseline && !passed);
  }
  return { panel, arm, group, ...count };
}

export function analyze({ cases, gold }, translate, evaluate, panels = {}) {
  const stats = [],
    summary = [],
    tasks = new Map(),
    controls = [],
    negatives = [];
  const groups = new Set(['all']);
  for (const t of cases) {
    const key = gold[t.uid],
      path = key.paths[0];
    if (path.length !== 1) continue;
    const { name, args } = path[0],
      def = t.tools[name];
    assert.deepEqual(t.sem.sources, [name]);
    assert(!def.blocked && !t.sem.banned.includes(name));
    const source = t.store.find(r => r.name === name && same(r.args, args));
    const anomaly = statistics(t, source);
    if (anomaly) stats.push(anomaly);
    const probes = fixtures(t, key, source.value);
    const scope = new Set(['all', ...probes.map(p => p.group)]);
    for (const g of scope) groups.add(g);
    const replay = (plan, used) => trial(t, def, probes, plan, evaluate, used);
    tasks.set(t.uid, { name, hash: digest(JSON.stringify(source.value)), scope, replay });
    const b6 = translate(t.sem, t.format);
    assert.equal(b6.source, name);
    controls.push({ groups: scope, ...replay(b6.plan) });
    if (scope.has('lower'))
      for (const g of ['lower', 'upper']) {
        negatives.push({ groups: new Set([g]), ...replay(flip(b6.plan, g)) });
      }
  }
  assert.deepEqual([cases.length, tasks.size, negatives.length], [200, 160, 120]);
  for (const g of groups) summary.push(summarize('control', 'B6', g, controls));
  for (const g of ['lower', 'upper']) summary.push(summarize('control', 'flipped', g, negatives));
  for (const [panel, snapshots] of Object.entries(panels))
    for (const arm of ['Best', 'Hybrid']) {
      const index = new Map(),
        records = [];
      for (const r of snapshots)
        if (r.mode === arm && tasks.has(r.uid)) {
          const k = r.uid + '/' + r.rep;
          assert([1, 2, 3].includes(r.rep) && !index.has(k), k);
          index.set(k, r);
        }
      for (const [uid, task] of tasks)
        for (const rep of [1, 2, 3]) {
          const r = index.get(uid + '/' + rep),
            groups = task.scope;
          if (!r) records.push({ groups, missing: true });
          else if (!r.correct || r.source !== task.name) records.push({ groups, excluded: true });
          else {
            assert.equal(r.hash, task.hash, uid);
            records.push({ groups, ...task.replay(r.plan, r.applied) });
          }
        }
      for (const g of groups) summary.push(summarize(panel, arm, g, records));
    }
  return { summary, stats };
}

export function main(data, translate, evaluate) {
  const expected = readFileSync(local('protocol.sha256'), 'utf8').split(' ')[0];
  assert.equal(digest(readFileSync(local('protocol.md'))), expected);
  const panels = {};
  for (const arg of process.argv.slice(2)) {
    const [, name, file] = /^(luna|terra)=(.+)$/.exec(arg) ?? [];
    assert(file && !panels[name], 'Expected luna=path or terra=path');
    panels[name] = readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean).map(JSON.parse);
  }
  const { summary, stats } = analyze(data, translate, evaluate, panels);
  const csv = rows => rows.map(r => r.join(',') + '\n').join('');
  const recorded = readFileSync(local('summary.csv'), 'utf8')
    .trim()
    .split('\n')
    .filter((line, i) => !i || line.startsWith('control,') || Object.hasOwn(panels, line.split(',')[0]));
  assert.equal(csv([Object.keys(summary[0]), ...summary.map(Object.values)]).trim(), recorded.join('\n'));
  assert.equal(
    readFileSync(local('stats.csv'), 'utf8'),
    csv([['uid', 'pair', 'source', 'rows', 'item_minutes', 'stated_minutes'], ...stats]),
  );
  console.log(
    csv([Object.keys(summary[0]), ...summary.filter(r => r.group === 'all' || r.arm === 'flipped').map(Object.values)]),
  );
}
