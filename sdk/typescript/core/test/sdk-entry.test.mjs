import assert from 'node:assert/strict';
import test from 'node:test';
import { MockLanguageModelV4 } from 'ai/test';
import { ToolKind, createAgent, tool } from '@agent-inside/core';
import { decisions } from '@agent-inside/core/ai-sdk';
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

test('one entry accepts both model contracts and rejects ambiguous settings before inference', async () => {
  const model = mock('model', [], []);
  const provider = defineProvider({ models: 'local', generate: assert.fail });
  assert.equal('createAgent' in (await import('@agent-inside/core/ai-sdk')), false);
  assert.doesNotThrow(() => createAgent({ model: provider }));
  assert.doesNotThrow(() => createAgent({ model: provider, decide: model }));
  assert.throws(() => createAgent({ model: provider, decide: provider }), TypeError);
  for (const settings of [
    { model: { models: 'local', transport: assert.fail, decide: assert.fail } },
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
    model.advanced = model.reasoning;
    const turn = await agent.run('hello');
    assert.equal(turn.text, 'done');
    assert.deepEqual(seen, [separate ? 'judge' : 'routine', 'advanced']);
    assert.equal(turn.usage.totalTokens, 6);
  });
}

const accept = '{"review":"accept"}';
for (const backend of ['sdk', 'direct']) {
  for (const [verdict, reason, expectedWrites] of [
    [accept, 'stop', 1],
    ['{"review":"unknown"}', 'stop', 0],
    ['{', 'stop', 0],
    [accept, 'error', 0],
    [accept, 'length', 0],
    [accept, 'content-filter', 0],
  ]) {
    test(
      backend +
        ': a dedicated decision model skips difficulty-only classification but reviews a write, verdict=' +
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
        const model =
          backend === 'direct'
            ? defineProvider({
                models: 'generation',
                decide: assert.fail,
                async generate() {
                  seen.push('generation');
                  return { status: 'calls', calls: [{ name: 'update', args: {} }], tokens: 3, cost: 0.015 };
                },
              })
            : mock('generation', [{ type: 'tool-call', toolCallId: '1', toolName: 'update', input: '{}' }], seen);
        const decide = mock('judge', [verdict], seen, reason);
        const result = await createAgent({ model, decide, tools: { update } }).run('Update', {
          limits: { maxSteps: 1 },
        });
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
}

test('input byte ceilings apply at agent registration for both transports', async () => {
  const calls = [];
  for (const model of [defineProvider({ models: 'small', generate: assert.fail }), mock('small', ['bad'], calls)]) {
    const agent = createAgent({ model, modelInputBytes: { small: 1 } });
    assert.equal((await agent.run('hello')).errorCode, 'unavailable');
    assert.throws(
      () => createAgent({ model: Object.assign(model, { modelInputBytes: { small: 1 } }) }),
      /modelInputBytes/,
    );
  }
  assert.deepEqual(calls, []);
});
