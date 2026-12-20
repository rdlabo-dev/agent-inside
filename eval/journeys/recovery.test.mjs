import { sdkOptions, scenarioAgent as createAgent } from '../../test/model-fixture.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { tool } from '@agent-inside/core';
import { z } from 'zod';
import { replay } from '../replay.mjs';

for (const maxSteps of [5, 2]) {
  test(`rejected warehouse lookups leave a limitation within ${maxSteps} steps`, async () => {
    const reviewed = [];
    const text = '現在の店頭在庫は確認できません。';
    const model = sdkOptions(
      replay({
        next({ tools }) {
          return tools?.some(t => t.name === 'central') ? { name: 'central', args: { name: '月丘' } } : { text };
        },
        review(proposal) {
          reviewed.push(proposal.calls?.[0]?.name ?? 'answer');
          return proposal.calls ? 'lookup' : 'accept';
        },
      }),
    );
    const central = tool({
      kind: 'read',
      description: 'Warehouse stock only',
      inputSchema: z.strictObject({ name: z.string() }),
      execute: () => assert.fail('Rejected lookup executed'),
    });
    const result = await createAgent({ model, tools: { central } }).run('月丘の今の店頭在庫は？', {
      limits: { maxSteps },
    });
    assert.deepEqual(reviewed, maxSteps === 5 ? ['central', 'central'] : ['central']);
    assert.equal(result.text, text);
  });
}

test('an unsupported draft is observable even when the turn completes', async () => {
  const model = sdkOptions(replay({ next: () => ({ text: '17本' }), review: () => assert.fail() }));
  const central = tool({
    kind: 'read',
    description: 'Warehouse stock only',
    inputSchema: z.strictObject({}),
    execute: () => assert.fail(),
  });
  const result = await createAgent({ model, tools: { central } }).run('店頭在庫は？', {
    limits: { maxSteps: 3 },
  });
  assert.equal(result.text, '17本');
  assert.equal(result.finishReason, 'completed');
});
