import { sdkOptions } from './support/models.mjs';
import { createAgent } from '@agent-inside/core';
import { createMcpServer } from '@agent-inside/mcp';
import { auth, tools, Scope, context, offlineRead } from './support/staff.mjs';
import { connect } from './support/local-auth.mjs';

const name = process.argv[2] ?? 'stock';
const { provider, format } = offlineRead(name);

const agent = createAgent({ ...sdkOptions(provider), tools });
const mcp = createMcpServer({ name: 'inventory', version: '1', tools, auth });

const turn = await agent.run('red', { context });
if (turn.finishReason !== 'completed') throw new Error(turn.finishReason);
console.log('Chat:', turn.text);

const client = await connect(mcp, auth, [Scope.Read]);
try {
  const result = await client.callTool({ name, arguments: { sku: 'red' } });
  if (result.isError) throw new Error(result.content[0].text);
  console.log('MCP:', format(result.structuredContent ?? result.content[0].text));
} finally {
  await client.close();
}
