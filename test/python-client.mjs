import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createAgentClient } from '@agent-inside/core/client';
import { z } from 'zod';

const responses = execFileSync('python', ['sdk/python/tests/client_contract.py'], { encoding: 'utf8' });
const lines = responses.trim().split('\n');
const remaining = new Set(
  ['text', 'structured', 'draft', 'approval', 'failure', 'revoked'].flatMap(name => [
    name + ':application/json',
    name + ':text/event-stream',
  ]),
);
for (const line of lines) {
  const [name, accept, status, body] = JSON.parse(line);
  assert.ok(remaining.delete(name + ':' + accept), `Unexpected or repeated ${name} ${accept}`);
  const stages = [];
  const card = z.object({ count: z.number() });
  const client = createAgentClient({
    endpoint: 'https://test/chat',
    fetch: async () => new Response(body, { status, headers: { 'Content-Type': accept } }),
    ...(name === 'structured' && { replySchema: card }),
    ...(name === 'draft' && { replySchema: z.object({ proposal: card }) }),
  });
  const stream = accept === 'text/event-stream';
  const turn = client.send('four', { onProgress: stage => stages.push(stage) });
  if (name === 'revoked') {
    assert.equal(status, stream ? 200 : 403);
    await assert.rejects(turn, { status: 403, code: 'forbidden' });
    continue;
  }
  if (name === 'failure') {
    await assert.rejects(turn, { status: 429, code: 'rate_limited' });
    continue;
  }
  const reply = await turn;
  if (stream) assert.ok(stages.length);
  assert.equal(reply.meta.threadId === null, name === 'text');
  if (name === 'draft') {
    assert.deepEqual(reply.data, { proposal: { count: 4 } });
  } else if (name === 'approval') {
    assert.equal(reply.finishReason, 'interrupted');
    assert.equal(reply.interrupt.summary, 'Change seats');
    assert.equal(reply.interrupt.changes.guests.after, 4);
  } else {
    assert.equal(reply.finishReason, 'completed');
    assert.deepEqual(reply.data, name === 'text' ? { text: 'four' } : { count: 4 });
  }
}
assert.deepEqual([...remaining], [], 'Missing Python responses');
