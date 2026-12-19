import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createAgent, tool } from '@agent-inside/core';
import { aiSdk } from '@agent-inside/core/ai-sdk';
import { z } from 'zod';
import { offlineProvider } from '../examples/typescript/support/local-provider.mjs';
import { actionSdk, lockedStore } from '../sdk/typescript/core/test/action-fixture.mjs';

const cases = JSON.parse(readFileSync(new URL('fixtures/tool-contract/turns.v1.json', import.meta.url)));
assert.ok(cases.length && cases.every(c => typeof c.id === 'string' && c.id.trim()));
assert.equal(new Set(cases.map(c => c.id)).size, cases.length);
const inputs = cases.map(({ expected, ...input }) => input);
const expected = cases.map(({ id, expected }) => ({ id, ...expected }));
const results = [];
for (const input of inputs) results.push({ id: input.id, ...(await observe(input)) });
assert.deepEqual(results, expected, 'TypeScript turn outcomes');
const python = execFileSync('python', ['sdk/python/tests/turn_contract.py'], {
  input: JSON.stringify(inputs),
  encoding: 'utf8',
});
assert.deepEqual(JSON.parse(python), expected, 'Python turn outcomes');

async function observe({ id, limits, budget, answer }) {
  const prompts = [];
  const model = aiSdk(
    offlineProvider('tables', prompt => {
      prompts.push(prompt);
      return { type: 'text', text: prompts.length === 1 ? JSON.stringify(answer) : 'four' };
    }),
  );
  if (limits || budget) {
    const turn = await createAgent({ model }).run('count', { limits, budget });
    return { status: turn.finishReason, code: turn.errorCode, calls: prompts.length };
  }
  const scope = ['owner'];
  if (id === 'typed') {
    const agent = createAgent({ model }).threads({ conversations: lockedStore() });
    const thread = agent.thread({ scope });
    const turn = await thread.run('count', { output: z.object({ count: z.number() }) });
    await agent.thread({ scope, id: thread.id }).run('repeat');
    const history = prompts[1].filter(m => m.role !== 'system').map(m => [m.role, m.content.map(c => c.text).join('')]);
    assert.deepEqual(history, [
      ['user', 'count'],
      ['assistant', JSON.stringify(answer)],
      ['user', 'repeat'],
    ]);
    return { status: turn.finishReason, output: turn.output, remembered: true };
  }
  const writes = [];
  const update = tool({
    kind: 'action',
    enabled: true,
    description: 'Change seats',
    inputSchema: z.object({ guests: z.number() }),
    preview: ({ guests }) => ({ revision: 'v1', summary: 'Change seats', changes: { guests: { after: guests } } }),
    execute({ guests }) {
      writes.push(guests);
      return 'saved';
    },
  });
  const thread = createAgent({ model: aiSdk(actionSdk([], { guests: 4 }, 'update')), tools: { update } })
    .threads({ conversations: lockedStore() }, { version: '1', checkpoints: true })
    .thread({ scope });
  const pending = await thread.run('change');
  assert.equal(pending.finishReason, 'interrupted');
  assert.deepEqual(writes, []);
  const { interruptId, expiresAt } = pending.interrupt;
  if (id === 'discard') assert.equal(await thread.discard(pending.runId), true);
  const now = Date.now;
  try {
    if (id === 'expiry') Date.now = () => expiresAt;
    const turn = await thread.resume({ interruptId, approved: id !== 'decline' });
    if (id === 'discard' || id === 'expiry')
      return { rejected: turn.errorCode === (id === 'discard' ? 'invalid_request' : 'thread_conflict'), writes };
    assert.ok(id === 'approve' || id === 'decline', id);
    return { status: turn.finishReason, writes };
  } finally {
    Date.now = now;
  }
}
