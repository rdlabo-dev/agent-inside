import { ToolKind, tool, createAgent } from '@agent-inside/core';
import { type Provider } from '@agent-inside/core/provider';
declare const provider: Provider;
const assistant = createAgent({ model: provider, tools: {} });
await assistant.run('Hello', { limits: { tokenBudget: 0 } });
// @ts-expect-error Only a per-run token count is accepted.
await assistant.run('Hello', { limitTokens: { usedTokens: 5 } });
const resultTurn = await assistant.run('Hello');
resultTurn.text.toUpperCase();
import { z } from 'zod';
const lookup = tool({
  kind: ToolKind.Read,
  description: 'Read stock',
  inputSchema: z.strictObject({ sku: z.string() }),
  execute: ({ sku }) => ({ sku, count: 12 }),
});
const shop = createAgent({ model: provider, tools: { stock: lookup } });
const stock = await shop.run('stock?');
stock.text.toUpperCase();
// @ts-expect-error Raw evidence is not a response field.
void stock.count;

const typed = await assistant.run('stock?', { output: z.object({ fields: z.array(z.object({ id: z.number() })) }) });
if (typed.finishReason === 'completed') typed.output.fields.map(field => field.id);
// @ts-expect-error The host cannot inject permissions into a turn.
assistant.run('red', { allowedTools: [] });

tool({ description: 'Count', inputSchema: z.object({}), execute: () => 1 });
// @ts-expect-error Explicit roles use the public enum.
tool({ kind: 'read', description: 'Count', inputSchema: z.object({}), execute: () => 1 });
