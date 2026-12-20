import { sdkOptions, scenarioAgent as createAgent } from '../../../../test/model-fixture.mjs';
import { offlineProvider } from '../../../../examples/typescript/support/local-provider.mjs';
import { tool as sdkTool } from 'ai';
import assert from 'node:assert/strict';
import test from 'node:test';
import { z } from 'zod';
import { tool } from '@agent-inside/core';
import { runtime } from '../dist/wasm.js';
import { runTurn } from '../dist/loop/turn.js';

const models = { routine: 'small', reasoning: 'medium', advanced: 'large' };
async function unexpected() {
  return assert.fail('Unexpected model call');
}
const provider = { models, decide: unexpected };
const structured = { ...provider, transport: unexpected };
const raw = {
  description: 'Reserve',
  inputSchema: z.object({}),
  kind: 'action',
  preview: () => ({ revision: '1', summary: 'Reserve', changes: {} }),
  execute: unexpected,
};

test('model sessions reject unbound action policies in every catalog shape', () => {
  for (const options of [
    { tools: { reserve: raw } },
    { tools: { reserve: { tool: raw } } },
    { sdkTools: { reserve: raw } },
    { tools: [{ ...raw, name: 'reserve', parameters: {} }] },
    { tools: { reserve: { tool: tool(raw) } } },
    {
      tools: {
        reserve: { tool: { inputSchema: raw.inputSchema, execute: unexpected }, needsApproval: true },
      },
    },
  ])
    assert.throws(() => createAgent({ model: sdkOptions(provider), ...options }), TypeError);
});

test('request admission cannot silently disappear on a non-custom request', () => {
  const allow = async () => false;
  assert.throws(() => createAgent({ model: sdkOptions(provider), allow }), /allow/);
  assert.throws(() => createAgent({ model: structured, allow }), /allow/);
});

test('a reviewed read does not authorize the following action', async () => {
  const calls = [];
  const stock = tool({
    kind: 'read',
    description: 'Stock',
    inputSchema: raw.inputSchema,
    execute() {
      calls.push('read');
      return 1;
    },
  });
  const reserve = tool({
    ...raw,
    preview() {
      calls.push('preview');
      return raw.preview();
    },
    execute: () => calls.push('write'),
  });
  const steps = ['stock', 'reserve'];
  const model = offlineProvider('other', () => {
    const toolName = steps.shift();
    return toolName
      ? { type: 'tool-call', toolCallId: toolName, toolName, input: '{}' }
      : { type: 'text', text: 'Confirmation required.' };
  });
  const agent = createAgent({ model: sdkOptions(model), tools: { stock, reserve } });
  const result = await agent.run('Check stock and reserve');
  assert.equal(result.finishReason, 'completed');
  assert.deepEqual(calls, ['read', 'preview']);
});

test('approval metadata cannot be discarded by a dynamic step or an SDK wrapper', async () => {
  await assert.rejects(
    runTurn({
      runtime: runtime(),
      review: unexpected,
      maxSteps: 1,
      query: () => ({ tools: [{ name: 'reserve', ...raw }] }),
      infer: unexpected,
    }),
    /tool/i,
  );
  let writes = 0;
  for (const needsApproval of [true, false, undefined]) {
    const sdk = sdkTool({ inputSchema: raw.inputSchema, needsApproval, execute: () => ++writes });
    for (const reserve of [sdk, { tool: sdk }]) {
      assert.throws(() => createAgent({ model: sdkOptions(provider), tools: { reserve } }), TypeError);
      assert.equal(writes, 0);
    }
  }
});
