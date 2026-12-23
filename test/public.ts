import { createAgent } from '@agent-inside/core';
import { openai } from '@ai-sdk/openai';
import { google } from '@ai-sdk/google';
import type { LanguageModelV4 } from '@ai-sdk/provider';
import { booking, tables } from './tools.ts';

declare const model: LanguageModelV4;
createAgent({ model: openai('gpt-4.1'), reviewer: google('gemini-2.5-flash'), tools: { tables } });
createAgent({ model, reviewer: google.decisionModel('gemini-decision-2'), tools: { tables } });
const _result: Promise<{ times: string[]; totalJPY: number }> = tables({ guests: 4 });
createAgent({ model, tools: { tables } }).run('four?');
const agent = createAgent({ model, tools: { tables, booking } });
agent.run('my booking?', { context: { allowed: true } });
// @ts-expect-error the host must supply a private context
agent.run('my booking?');
// @ts-expect-error the host must supply a private context
booking({});
// @ts-expect-error guest count must be numeric
tables({ guests: '4' });
import { createMcpServer } from '@agent-inside/mcp';
const server = createMcpServer({ name: 'venue', version: '1', tools: { tables, booking } });
declare const request: Request;
server.handle(request, { context: { allowed: true } });
// @ts-expect-error private reads require host context
server.handle(request);

import { bookingTools } from './booking.ts';
import type { ThreadStorage } from '@agent-inside/core';
declare const storage: ThreadStorage;
declare const guest: Parameters<typeof bookingTools.booking>[1]['context'];
const shared = createAgent({ model, tools: bookingTools, version: '1' });
const access = { context: guest, storage };
const pending = await shared.run('Change my booking', access);
if (pending.finishReason === 'pending') {
  pending.toolId.toUpperCase();
  pending.warnings?.map(warning => warning.toUpperCase());
  pending.expiresAt.toFixed();
  // @ts-expect-error pending fields are top-level
  void pending.interrupt;
  // @ts-expect-error the tool preview callback does not add a result property
  void pending.preview;
  shared.run({ approve: pending.actionId }, access);
  shared.run({ reject: pending.actionId }, access);
  // @ts-expect-error a decision cannot supply model input
  shared.run({ approve: pending.actionId }, { ...access, prior: [] });
  // @ts-expect-error only one decision per request
  shared.run({ approve: pending.actionId, reject: pending.actionId }, access);
}
shared.restore('thread', access);
shared.handle(request, access);
const saved = createAgent({ model, tools: bookingTools, storage, version: '1' }).thread();
const offer = await saved.run('Change my booking', { context: guest });
if (offer.finishReason === 'pending') {
  offer.summary.toUpperCase();
  saved.resume({ actionId: offer.actionId, approved: true }, { context: guest });
}
if (offer.actionStatus === 'completed') offer.actionId.toUpperCase();
saved.resume({ actionId: 'abc', approved: true }, { context: guest });
saved.restore({ context: guest });
// @ts-expect-error direct actions require their application context
bookingTools.update({ guests: 4 });
await bookingTools.update({ guests: 4 }, { context: guest });
// @ts-expect-error proposal requests belong to the agent
bookingTools.update({ guests: 4 }, { context: guest, preview: true });
// @ts-expect-error direct actions cannot accept a confirmation hash
bookingTools.update({ guests: 4 }, { context: guest, hash: 'old' });
const legacy = { context: guest, preview: false };
// @ts-expect-error reject legacy options even when passed through a variable
bookingTools.update({ guests: 4 }, legacy);
// @ts-expect-error a write cannot be registered on a read-only MCP transport
createMcpServer({ name: 'venue', version: '1', tools: bookingTools });

agent.handle(request, { context: { allowed: true }, tokenBudget: 10 });
// @ts-expect-error HTTP cancellation is owned by Request.signal
agent.handle(request, { context: { allowed: true }, signal: new AbortController().signal });
// @ts-expect-error HTTP progress is requested with the Accept header
agent.handle(request, { context: { allowed: true }, onProgress() {} });
// @ts-expect-error access still requires the host context
agent.handle(request);

import { z } from 'zod';
const typed = await createAgent({ model })
  .thread()
  .run('price', { output: z.object({ total: z.int() }) });
const _total: number | undefined = typed.output?.total;
// @ts-expect-error preserve the inferred schema
void typed.output?.unknown;
const version = '1';
const tools = bookingTools;
declare function confirmInApp(
  context: typeof guest,
  threadId: string,
  actionId: string,
  interrupt: import('@agent-inside/core').Interrupt,
): Promise<boolean>;
createMcpServer({
  name: 'venue',
  tools,
  storage,
  version,
  async approve({ threadId, actionId, context, interrupt }) {
    return await confirmInApp(context, threadId, actionId, interrupt);
  },
});

const direct = createAgent({ tools, storage, version });
direct.handle(request, { context: guest });
// @ts-expect-error approval endpoints still require context
direct.handle(request);
direct.run({ name: 'update', args: { guests: 3 } }, { context: guest, approvalTimeoutMs: 60_000 });
// @ts-expect-error only proposals can set the approval window
direct.run({ approve: 'id' }, { context: guest, approvalTimeoutMs: 60_000 });
// @ts-expect-error proposal requires the authenticated host context
direct.run({ name: 'update', args: { guests: 3 } });
// @ts-expect-error no model is configured
direct.run('Change to four', { context: guest });
// @ts-expect-error a read-only thread cannot approve changes
agent.thread().resume({ actionId: 'id', approved: true }, { context: { allowed: true } });
// @ts-expect-error a thread owns its history
saved.run('again', { context: guest, prior: [] });
const draft = await createAgent({ model }).run('Add two guests', {
  output: bookingTools.update.inputSchema,
  ephemeral: { guests: 2 },
});
if (draft.output) draft.output.guests.toFixed();
createAgent({ model, reviewer: model, tools: { tables } }).run('Which?', {
  instructions: 'Use JPY',
  prior: [['When?', 'Tonight']],
});

// Consumers can still type their own factories and specialize an existing model.
const connection: Parameters<typeof createAgent>[0]['model'] = model;
const standard: ReturnType<typeof createAgent> = createAgent({ model: { ...model, modelId: 'custom' } });
standard.run('Hello');
standard.handle(request);
createAgent({ model: connection });

// A registry assembled at runtime may contain only reads.
declare const registry: Record<
  string,
  import('@agent-inside/core').Read<object> | import('@agent-inside/core').Action<object>
>;
const dynamic = createAgent({ model, tools: registry, storage, version }).thread();
// @ts-expect-error check that the registry actually supplied actions first
dynamic.restore();
dynamic.restore?.();
// @ts-expect-error actions need a durable store and a contract version
createAgent({ model, tools });
// @ts-expect-error a read-only registry needs a model
createAgent({ tools: { tables }, storage, version });
// @ts-expect-error only actions can be proposed
direct.run({ name: 'booking', args: {} }, { context: guest });
// @ts-expect-error unknown action
direct.run({ name: 'typo', args: { guests: 3 } }, { context: guest });
// @ts-expect-error guests must be numeric
direct.run({ name: 'update', args: { guests: '3' } }, { context: guest });
// An application can assemble a read-only registry at runtime.
createAgent({ model, tools: registry }).run('Tonight?');
const mixed = { single: registry.single };
createAgent({ model, tools: mixed, storage, version }).thread().restore?.();
createAgent({ tools: mixed, storage, version }).run({ name: 'single', args: {} });

// Supplying just the context leaves the registry dynamic.
const contextual = createAgent<typeof guest>({ model, tools, storage, version }).thread();
// @ts-expect-error explicit context alone cannot guarantee an action
contextual.restore({ context: guest });
const explicit = createAgent<typeof guest, typeof tools>({ model, tools, storage, version });
explicit.thread().restore({ context: guest });
// @ts-expect-error a known action needs storage and version even with explicit types
createAgent<typeof guest, typeof tools>({ model, tools });
const form = createAgent<typeof guest, typeof tools>({ tools, storage, version });
// @ts-expect-error an explicitly typed registration still checks the action input
form.run({ name: 'update', args: { guests: '3' } }, { context: guest });

import { type as ark } from 'arktype';
import { tool } from '@agent-inside/core';
const stock = tool({
  description: 'Get stock',
  inputSchema: ark({ sku: 'string' }),
  outputSchema: ark({ quantity: 'number' }),
  execute: ({ sku }) => ({ quantity: sku.length }),
});
const _stock: Promise<{ quantity: number }> = stock({ sku: 'A' });
// @ts-expect-error the SKU must be a string
stock({ sku: 1 });
const _draft: Promise<{ output?: { quantity: number } }> = createAgent({ model, tools: { stock } }).run('Draft', {
  output: stock.outputSchema,
});
tables.inputSchema.safeParse({ guests: 4 });

const approvedOnly = tool({
  id: 'reserve',
  direct: false,
  description: 'Reserve seats',
  inputSchema: z.object({ seats: z.int() }),
  outputSchema: z.string(),
  preview: ({ seats }) => ({ revision: '1', summary: 'Reserve?', changes: { seats } }),
  execute({ seats }, { revision, actionId }) {
    return [seats.toFixed(), revision.toUpperCase(), actionId.toUpperCase()].join('/');
  },
});
// @ts-expect-error Only the SDK can supply the approved revision and action ID.
approvedOnly({ seats: 2 });
createAgent({ tools: { approvedOnly }, storage, version }).run({ name: 'approvedOnly', args: { seats: 2 } });
tables({ guests: 2 }, { signal: request.signal, logger: console });
