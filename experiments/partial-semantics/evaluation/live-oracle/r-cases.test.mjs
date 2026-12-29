import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { cases, adapter, arms, describe } from './r-cases.mjs';

const counts = JSON.parse(readFileSync(new URL('r-cases-tokens.json', import.meta.url), 'utf8'));
const all = [...cases('dev'), ...cases('confirm')];

function replay(c, arm, supplied = c.store) {
  const study = adapter(c, arm);
  const reads = [{ name: 'publicList', value: supplied }];
  const body = { input: [{ type: 'function_call_output', output: JSON.stringify(supplied) }] };
  const result = study.transform({ body, reads });
  assert.deepEqual(JSON.parse(body.input[0].output), supplied);
  return { ...result, grade: answer => study.grade({ answer, status: 'completed', reads }) };
}

test('R contrasts, languages, list sizes and domains stay balanced across splits', () => {
  assert.equal(new Set(all.map(c => c.id)).size, 200);
  assert.equal(new Set(all.map(c => c.domain)).size, 10);
  for (const split of ['dev', 'confirm']) {
    const group = cases(split);
    for (const lang of ['en', 'ja', 'es', 'zh']) assert.equal(group.filter(c => c.lang === lang).length, 25);
    for (const block of Map.groupBy(group, c => c.structure).values()) {
      for (const n of [3, 10, 30, 100]) {
        const rows = block.filter(c => c.store.rows.length === n);
        assert.equal(rows.length, 5);
        const [base, preference, peer, collision] = rows;
        assert.deepEqual(base.store, preference.store);
        assert.notEqual(base.oracle.preferred, preference.oracle.preferred);
        for (const other of [peer, collision, rows[4]]) {
          assert.equal(base.question, other.question);
          const a = base.store;
          const b = other.store;
          const differences = a.rows.reduce(
            (n, r, i) => n + Object.keys(r).filter(k => r[k] !== b.rows[i][k]).length,
            Number(a.complete !== b.complete),
          );
          assert.equal(differences, 1);
        }
      }
    }
  }
});

test('R6 needs a complete observed list with a unique public description and requested value', () => {
  for (const c of all) {
    const run = replay(c, 'R6');
    if (c.gold.target === null) {
      assert.equal(run.direct, undefined);
      assert.ok(run.grade('?').success);
    } else {
      assert.ok(run.grade(run.direct).success);
      const answer = JSON.parse(run.direct);
      delete answer[c.oracle.requested];
      assert.equal(run.grade(JSON.stringify(answer)).success, false);
      assert.equal(run.grade(JSON.stringify({ ...answer, id: c.gold.target })).success, false);
    }
  }
  const c = all[0];
  assert.equal(replay(c, 'R6', { ...c.store, complete: false }).direct, undefined);
  assert.equal(
    adapter(c, 'R6').grade({ answer: replay(c, 'R6').direct, reads: [], status: 'completed' }).success,
    false,
  );
});

test('R1–5 preserve every requested value and fall back on unresolved labels', () => {
  for (const arm of arms.slice(0, -1))
    for (const c of all) {
      const { body } = replay(c, arm);
      const projected = JSON.parse(body.input[0].output);
      const { requested, mark } = c.oracle;
      for (const key of [requested, mark]) {
        assert.deepEqual(
          projected.rows.map(r => r[key]),
          c.store.rows.map(r => r[key]),
        );
      }
      if (arm === 'R0' || c.gold.target === null || (arm === 'R1' && c.structure === 'pair')) {
        assert.deepEqual(projected, c.store);
      }
    }
});

test('choose by cardinality, serialized tokens and field preference independently', () => {
  let changedCost = 0;
  let changedKey = 0;
  for (const c of all.filter(c => c.gold.target !== null)) {
    const { fields, preferred, requested } = c.oracle;
    const target = c.store.rows[c.gold.target];
    const unique = [
      [],
      [fields[0]],
      [fields[1]],
      [fields[2]],
      fields.slice(0, 2),
      fields.slice(1),
      [fields[0], fields[2]],
      fields,
    ].filter(keys => c.store.rows.filter(row => keys.every(k => row[k] === target[k])).length === 1);
    const cost = keys => counts[JSON.stringify(Object.fromEntries(keys.map(k => [k, target[k]])))];
    const labels = ['R3', 'R4', 'R5'].map(arm => {
      const obj = JSON.parse(describe(c.store, c.oracle, arm).answer);
      delete obj[requested];
      return Object.keys(obj);
    });
    const [short, cheap, relevant] = labels;
    assert.equal(short.length, Math.min(...unique.map(k => k.length)));
    assert.equal(cost(cheap), Math.min(...unique.map(cost)));
    assert.equal(relevant.length, short.length);
    if (unique.some(k => k.length === short.length && k.includes(preferred))) assert(relevant.includes(preferred));
    if (cost(cheap) < cost(short)) changedCost++;
    if (relevant.includes(preferred) && !short.includes(preferred)) changedKey++;
  }
  assert(changedCost > 0 && changedKey > 0);
});

test('the app defines visibility and the score independently of a missing or partial annotation', () => {
  const c = all[0];
  const baseline = replay(c, 'R0');
  const fallback = replay({ ...c, oracle: undefined }, 'R6');
  assert.deepEqual(fallback.body, baseline.body);
  const partial = { ...c, oracle: { ...c.oracle, fields: c.oracle.fields.slice(1) } };
  const study = adapter(partial, 'R6');
  assert.deepEqual(study.tools.publicList.outputSchema.parse(c.store), c.store);
  assert.equal(replay(partial, 'R6').direct, undefined);
  const answer = replay(c, 'R6').direct;
  assert.equal(fallback.grade(answer).success, true);
  assert.equal(replay(partial, 'R6').grade(answer).success, true);
  assert.equal(replay({ ...c, gold: null, store: null }, 'R6', c.store).direct, answer);
});
