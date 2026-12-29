import assert from 'node:assert/strict';
import test from 'node:test';
import { conversions, evaluate, pairs, summarize } from './n-counter.mjs';

const panel = [...pairs()];
test('counterfactuals change the key and keep raw and tuple records independently decodable', () => {
  for (const pair of panel) {
    assert.notEqual(pair.left.gold, pair.right.gold);
    const json = evaluate(pair, 'N0');
    const arrays = evaluate(pair, 'N2');
    for (const [side, world] of [
      ['a', pair.left],
      ['b', pair.right],
    ]) {
      assert.deepEqual(JSON.parse(json[side].text).records, world.records);
      const { fields, rows } = JSON.parse(arrays[side].text);
      assert.deepEqual(
        rows.map(row => Object.fromEntries(fields.map((key, i) => [key, row[i]]))),
        world.records,
      );
    }
  }
  for (const split of ['dev', 'confirm']) {
    const originals = panel.filter(p => p.scope === split);
    assert.equal(originals.length, 44);
    assert.equal(originals.filter(p => p.kind === 'conflict').length, 4);
    for (const pair of originals) assert.equal(evaluate(pair, 'N7').collision, false);
  }
});

test('the collector distinguishes a raw fallback from an ambiguous line and counts both answers of a pair', () => {
  for (const p of panel.filter(p => p.kind === 'same-name')) {
    const result = evaluate(p, 'N7');
    assert.equal(result.fallbacks, 1);
    assert.deepEqual(JSON.parse(result.b.text).records, p.right.records);
  }
  const example = panel.find(p => p.kind === 'resolved-lines' && p.lang === 'en');
  const output = evaluate(example, 'N7');
  assert.equal(output.a.text, 'For Aster, the tag is red.\nFor Aster, the tag is blue.');
  assert.equal(output.b.text, output.a.text);
  assert.equal(output.collision, true);
  const { calculations, collisions } = summarize();
  for (const [scope, metrics] of Object.entries(calculations)) {
    assert.equal(
      Object.values(metrics).reduce((a, b) => a + b, 0),
      2 * collisions[scope].pairs,
    );
  }
});

test('annotation ablation leaves the records and question fixed and drops only the qualifier', () => {
  const complete = panel.filter(p => p.scope === 'complete');
  const omitted = panel.filter(p => p.scope === 'omitted');
  assert.equal(complete.length, 12);
  assert.equal(omitted.length, 12);
  for (const [i, pair] of complete.entries()) {
    assert.deepEqual(omitted[i], {
      ...pair,
      scope: 'omitted',
      oracle: { ...pair.oracle, predicates: pair.oracle.predicates.slice(0, 1) },
    });
    assert.equal(evaluate(pair, 'N7').collision, false);
    assert.equal(evaluate(omitted[i], 'N7').collision, true);
  }
});

test('the conversion key uses exact decimal digits independently of the tested calculator', () => {
  const grid = [...conversions()];
  assert.equal(grid.length, 10000);
  assert.equal(new Set(grid.map(r => r.value)).size, 10000);
  for (const row of grid) {
    assert.equal(String(BigInt(row.value.split(' ')[0].replace('.', ''))), row.expected);
  }
  assert.equal(grid[1000].expected, '1001');
  assert.equal(grid[1249].actual, '1250');
});
