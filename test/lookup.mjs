// Run the same public lookup in the app, through chat and over local MCP.
import assert from 'node:assert/strict';
import { createAgent } from '@agent-inside/core';
import { createMcpServer } from '@agent-inside/mcp';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { tables } from './tools.ts';

const tools = { tables };
const args = { guests: 4 };
const app = await tables(args);

// Script only the model. The chat answer comes from the real tool result.
const model = {
  async doGenerate({ prompt, tools }) {
    if (!tools) return { content: [{ type: 'text', text: 'accept' }] };
    const last = prompt.at(-1);
    const part =
      last.role === 'tool'
        ? { type: 'text', text: JSON.stringify(last.content[0].output.value) }
        : { type: 'tool-call', toolName: 'tables', input: JSON.stringify(args) };
    return { content: [part] };
  },
};
const reply = await createAgent({ model, tools }).run('A table for four?');
const chat = JSON.parse(reply.output);

const server = createMcpServer({ name: 'venue', version: '1', tools });
const client = new Client({ name: 'local', version: '1' });
try {
  await client.connect(
    new StreamableHTTPClientTransport(new URL('https://demo.test/mcp'), {
      fetch: (url, init) => server.handle(new Request(url, init)),
    }),
  );
  const mcp = (await client.callTool({ name: 'tables', arguments: args })).structuredContent;
  assert.deepEqual(chat, app);
  assert.deepEqual(mcp, app);
  console.log({ app, chat, mcp });
} finally {
  await client.close();
}
