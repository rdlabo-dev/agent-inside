import assert from 'node:assert/strict';
import test from 'node:test';
import { MockLanguageModelV4 } from 'ai/test';
import { createAgent as direct, tool, ToolKind } from '@agent-inside/core';
import { createAgent, decisions } from '@agent-inside/core/ai-sdk';
import { defineProvider } from '@agent-inside/core/provider';

function mock(modelId, outputs, seen, reason = 'stop') {
  return new MockLanguageModelV4({
    modelId,
    async doGenerate() {
      seen.push(modelId);
      const next = outputs.shift();
      const text = typeof next === 'string';
      return {
        content: text ? [{ type: 'text', text: next }] : [next],
        finishReason: { unified: text ? reason : 'tool-calls' },
        providerMetadata: { gateway: { cost: '0.015' } },
        usage: { inputTokens: { total: 2 }, outputTokens: { total: 1 } },
        warnings: [],
      };
    },
  });
}

test('both entries reject misplaced connections and incomplete tiers before inference', () => {
  const model = mock('model', [], []);
  const provider = defineProvider({ models: 'local', generate: assert.fail });
  assert.throws(() => direct({ model }), /ai-sdk/);
  assert.throws(() => direct({ model: provider, decide: model }), /decide/);
  for (const settings of [
    { model: provider },
    { model, decide: provider },
    { model, decide: ' ' },
    { model, models: {} },
    { model, reviewer: model },
    { model: { routine: model, reasoning: model } },
    { model: { routine: '', reasoning: model, advanced: model } },
    { model: { routine: model, reasoning: model, advanced: model, other: model } },
  ])
    assert.throws(() => createAgent(settings), TypeError);
  assert.equal(typeof decisions(model), 'function');
});

for (const separate of [false, true]) {
  test('tiers route to advanced with ' + (separate ? 'a dedicated judge' : 'the routine judge'), async () => {
    const seen = [];
    const classify = '{"difficulty":{"choice":"advanced","confidence":1}}';
    const model = {
      routine: mock('routine', [classify], seen),
      reasoning: mock('reasoning', [], seen),
      advanced: mock('advanced', ['done'], seen),
    };
    const agent = createAgent({ model, ...(separate && { decide: mock('judge', [classify], seen) }) });
    const turn = await agent.run('hello');
    assert.equal(turn.text, 'done');
    assert.deepEqual(seen, [separate ? 'judge' : 'routine', 'advanced']);
    assert.equal(turn.usage.totalTokens, 6);
  });
}

const accept = '{"review":"accept"}';
for (const [verdict, reason, expectedWrites] of [
  [accept, 'stop', 1],
  ['{"review":"unknown"}', 'stop', 0],
  ['{', 'stop', 0],
  [accept, 'error', 0],
  [accept, 'length', 0],
  [accept, 'content-filter', 0],
]) {
  test(
    'a dedicated decision model skips difficulty-only classification but reviews a write, verdict=' +
      verdict +
      ', finish=' +
      reason,
    async () => {
      const seen = [];
      let writes = 0;
      const update = tool({
        kind: ToolKind.Action,
        description: 'Update',
        approval: 'not_required',
        execute() {
          writes++;
          return 'done';
        },
      });
      const model = mock('generation', [{ type: 'tool-call', toolCallId: '1', toolName: 'update', input: '{}' }], seen);
      const decide = mock('judge', [verdict], seen, reason);
      const result = await createAgent({ model, decide, tools: { update } }).run('Update', { limits: { maxSteps: 1 } });
      assert.deepEqual(seen, ['generation', 'judge']);
      assert.equal(writes, expectedWrites);
      assert.equal(result.usage.totalTokens, 6);
      assert.equal(result.usage.cost, 0.03);
      assert.deepEqual(
        result.usage.calls.map(c => [c.stage, c.cost]),
        [
          ['generate', 0.015],
          ['review', 0.015],
        ],
      );
    },
  );
}
