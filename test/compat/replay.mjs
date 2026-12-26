import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createAgent, tool } from '@agent-inside/core';
import { createMcpServer } from '@agent-inside/mcp';
import { z } from 'zod';
import rows from './python-3d823c4c.json' with { type: 'json' };
import cases from './replay.json' with { type: 'json' };

const incoming = JSON.parse(readFileSync(0, 'utf8'));
assert.equal(incoming.length, cases.length);
for (const [i, [status, mime, raw]] of incoming.entries()) {
  const [, , , code, media, expected] = cases[i];
  assert.equal(status, code, raw);
  assert.equal(mime, media);
  let body = raw;
  if (mime === 'text/event-stream') {
    assert.match(raw, /\r?\n\r?\n$/);
    const frames = raw.trim().split(/\r?\n\r?\n/);
    assert.equal(frames.length, 1);
    assert.equal(frames[0].split(/\r?\n/)[0], expected.error ? 'event: error' : 'event: result');
    body = frames[0].split('data: ')[1];
  }
  const value = JSON.parse(body);
  if (expected.jsonrpc) {
    assert.ok(!('error' in value));
    if ('isError' in value.result) assert.equal(value.result.isError, false);
    assert.equal(value.result.structuredContent, 'East');
  }
  assert.partialDeepStrictEqual(value, expected);
  assert.ok(!('usage' in value));
  if (value.status === 'outcome_unknown') assert.ok(!('actionId' in value));
}

Date.now = () => 1800000900000;
const data = new Map(
  Object.values(rows).map(row => [
    JSON.parse(row.state).id,
    { ...row, messages: row.messages.map(({ message_id, ...m }) => ({ ...m, messageId: message_id })) },
  ]),
);
const storage = {
  load: key => structuredClone(data.get(key)),
  save(key, row) {
    if (data.get(key).version !== row.version) return false;
    data.set(key, { ...row, version: row.version + 1 });
    return true;
  },
};
let calls = 0;
function forbidden() {
  calls++;
  assert.fail('Unexpected action');
}
const agent = createAgent({
  version: '1',
  tools: {
    update: tool({
      id: 'booking.update',
      description: 'Change guests',
      inputSchema: z.object({ guests: z.int() }),
      outputSchema: z.int(),
      preview: forbidden,
      execute: forbidden,
    }),
  },
  model: {
    async doGenerate({ prompt, tools }) {
      if (tools) assert.match(JSON.stringify(prompt), /Change to four/);
      return { content: [{ type: 'text', text: tools ? 'Continued' : 'accept' }] };
    },
  },
});
const server = createMcpServer({
  name: 'demo',
  version: '1',
  tools: {
    region: tool({
      description: 'Get region',
      enabled: true,
      inputSchema: z.object({ name: z.string() }),
      outputSchema: z.string(),
      execute: ({ name }) => name,
    }),
  },
});
const responses = [];
for (const [path, headers, body] of cases) {
  const req = new Request('https://demo.test/' + path, { method: 'POST', headers, body: JSON.stringify(body) });
  const res = path === 'mcp' ? await server.handle(req) : await agent.handle(req, { storage });
  responses.push([res.status, res.headers.get('content-type').split(';')[0], await res.text()]);
}
assert.equal(calls, 0);
process.stdout.write(JSON.stringify(responses));
