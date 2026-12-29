import test from 'node:test';
import assert from 'node:assert/strict';
import { jobs, smoke, complete, panels } from './study.mjs';

test('every panel has complete repeat blocks and a paired control', () => {
  for (const name of Object.keys(panels)) {
    const queue = jobs(name);
    assert.equal(queue.length, 24600);
    assert.equal(new Set(queue.map(j => j.id)).size, queue.length);
    const pilot = smoke(queue);
    assert.equal(pilot.length, 82);
    assert.equal(new Set(pilot.map(j => j.arm)).size, pilot.length);
    for (const group of Map.groupBy(queue, j => j.block).values()) {
      const controls = new Set(group.map(j => j.arm));
      assert.ok(group.every(j => controls.has(j.baseline) && j.case.id === group[0].case.id));
    }
    for (const arm of Map.groupBy(queue, j => j.arm).values()) {
      const counts = Map.groupBy(arm, j => j.case.lang);
      assert.deepEqual(
        [...counts.values()].map(a => a.length),
        [75, 75, 75, 75],
      );
      for (const c of Map.groupBy(arm, j => j.case.id).values()) {
        assert.deepEqual(
          c.map(j => j.rep),
          [1, 2, 3],
        );
      }
    }
  }
});

test('the standalone provider request cannot depend on the answer label', async () => {
  const bodies = [];
  const send = async body => {
    bodies.push(body);
    return { output: [{ content: [{ text: 'U' }] }], usage: { input_tokens: 123, output_tokens: 5 } };
  };
  for (const j of smoke(jobs('dev')).filter(j => !j.adapter)) {
    const a = await complete(j, send);
    const b = await complete({ ...j, case: { ...j.case, gold: j.case.gold === 'U' ? 'T' : 'U' } }, send);
    assert.deepEqual(bodies.at(-1), bodies.at(-2));
    assert.notEqual(a.success, b.success);
    assert.equal(a.inputTokens, 123);
    assert.equal(a.outputTokens, 5);
  }
});
