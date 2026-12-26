// Consumer and stored rows frozen at 67ae76f6. Keep approval time inside the recorded window.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createAgent, tool, type Thread, type ThreadStorage } from '@agent-inside/core';
import { MockLanguageModelV4 } from 'ai/test';
import { z } from 'zod';

Date.now = () => 1_800_000_001_000;
const rows: Record<string, Thread> = JSON.parse(readFileSync(new URL('./threads.json', import.meta.url), 'utf8'));
assert.deepEqual(Object.keys(rows).sort(), ['chat', 'claimed', 'compressed', 'pending', 'receipt']);
let writes = 0;
const update = tool({
  id: 'booking.update',
  description: 'Update booking',
  inputSchema: z.object({ guests: z.number() }),
  outputSchema: z.number(),
  preview: ({ guests }) => ({ summary: 'Update?', changes: { guests }, revision: '1' }),
  execute({ guests }, { revision }) {
    assert.equal(revision, '1');
    assert.equal(guests, 4);
    writes++;
    return guests;
  },
});
const model = new MockLanguageModelV4({
  modelId: 'offline',
  async doGenerate({ prompt, tools }) {
    if (tools) assert.match(JSON.stringify(prompt), /Terrace/);
    return {
      content: [{ type: 'text', text: tools ? 'Continued' : 'accept' }],
      finishReason: { unified: 'stop', raw: undefined },
      usage: {
        inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
        outputTokens: { total: 1, text: 1, reasoning: 0 },
      },
      warnings: [],
    };
  },
});
const agent = createAgent({ model, tools: { update }, version: '1' });
for (const [key, row] of Object.entries(rows)) {
  const threadId: string = JSON.parse(row.state).id;
  let current = row;
  const storage: ThreadStorage = {
    async load(id) {
      assert.equal(id, threadId);
      return structuredClone(current);
    },
    async save(id, next) {
      assert.equal(id, threadId);
      assert.equal(next.version, current.version);
      current = { ...next, version: next.version + 1 };
      return true;
    },
  };
  const result = await agent.restore(threadId, { storage });
  assert.equal(current, row);
  if (key === 'chat' || key === 'compressed') {
    assert.equal(result.status, 'completed');
    assert.equal(result.output, 'OK');
    assert.equal(result.history.at(-2)?.content, key === 'chat' ? 'Table?' : 'Time?');
    if (key === 'compressed') assert.equal((await agent.run('Where?', { threadId, storage })).output, 'Continued');
  } else if (key === 'claimed') {
    assert.equal(result.status, 'outcome_unknown');
  } else {
    assert.equal(result.status, key === 'pending' ? 'pending' : 'executed');
    const before = writes;
    const actionId: string = JSON.parse(row.state).action.id;
    assert.equal(result.actionId, actionId);
    const approved = await agent.run({ actionId, action: 'approve', storage });
    assert.equal(approved.status, 'executed');
    assert.equal(writes - before, key === 'pending' ? 1 : 0);
  }
}
assert.equal(writes, 1);
