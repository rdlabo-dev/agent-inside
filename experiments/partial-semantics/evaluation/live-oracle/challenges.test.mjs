import assert from 'node:assert/strict';
import test from 'node:test';
import { jobs } from './challenges.mjs';
import { inputs } from './g1.mjs';
import { design } from './analyze-g1.mjs';

test('counterchecks repeat identical prompts and balance format assignments without seeing outcomes', () => {
  const source = new Map(inputs(false).map(r => [r.id, r.input]));
  const all = jobs();
  assert.equal(all.length, 4968);
  assert.equal(new Set(all.map(j => j.id)).size, 4968);
  const versions = Map.groupBy(all, j => j.variant);
  for (const v of ['a', 'b', 'c']) {
    assert.equal(versions.get(v).length, 540);
    for (const j of versions.get(v)) assert.equal(j.input, source.get(j.source));
  }
  for (const group of Map.groupBy(versions.get('a'), j => design.get(j.source).arm).values())
    assert.equal(group.length, 135);
  for (const j of versions.get('swap')) assert.ok(j.input.includes('F if necessarily true, T if necessarily false'));
  for (const j of versions.get('reverse')) {
    const lines = source.get(j.source).split('\n');
    lines.splice(4, 3, ...lines.slice(4, 7).reverse());
    assert.equal(j.input, lines.join('\n'));
  }
  for (const v of ['instruction', 'declarative']) {
    assert.equal(versions.get(v).length, 864);
    for (const j of versions.get(v)) assert.equal(design.get(j.source).task, 'none');
  }
});
