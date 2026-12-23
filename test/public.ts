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
const reader = createAgent({ model });
const threadId = 'thread';
reader.run('What about six?', { threadId, storage });
declare const saved: { threadId?: string; storage: ThreadStorage };
reader.run('Continue', saved);
reader.run('How many?', { threadId: Math.random() ? threadId : undefined, storage });
// @ts-expect-error the question is always a string
reader.run({ threadId, question: 'Four' }, { storage });
// @ts-expect-error a follow-up needs scoped storage even for reads
reader.run('Four', { threadId });
// @ts-expect-error a saved conversation already has its own history
reader.run('Four', { threadId, storage, prior: [] });
// @ts-expect-error internal handlers are not public
tables.invoke({});
// @ts-expect-error internal handlers are not public
tables.allowed({});
// @ts-expect-error internal handlers are not public
bookingTools.update.allowed({});
declare const guest: Parameters<typeof bookingTools.booking>[1]['context'];
const shared = createAgent({ model, tools: bookingTools, version: '1' });
const access = { context: guest, storage };
const pending = await shared.run('Change my booking', access);
if (pending.status === 'pending') {
  pending.toolId.toUpperCase();
  pending.warnings?.map(warning => warning.toUpperCase());
  pending.expiresAt.toFixed();
  // @ts-expect-error pending fields are top-level
  void pending.interrupt;
  // @ts-expect-error the tool preview callback does not add a result property
  void pending.preview;
  shared.run({ actionId: pending.actionId, action: 'approve', ...access });
  shared.run({ actionId: pending.actionId, action: 'reject', ...access });
  // @ts-expect-error a decision cannot supply model input
  shared.run({ actionId: pending.actionId, action: 'approve', ...access, prior: [] });
  // @ts-expect-error old decision keys cannot be mixed with the new pair
  shared.run({ actionId: pending.actionId, action: 'approve', reject: pending.actionId, ...access });
}
shared.restore('thread', access);
shared.handle(request, access);
// @ts-expect-error storage belongs to a request
createAgent({ model, storage });
// @ts-expect-error actions require scoped storage
shared.run('Change my booking', { context: guest });
// @ts-expect-error direct actions require their application context
bookingTools.update({ guests: 4 });
await bookingTools.update({ guests: 4 }, { context: guest, storage });
await bookingTools.update({ guests: 4 }, { context: guest, preview: false });
// @ts-expect-error previews need storage
bookingTools.update({ guests: 4 }, { context: guest, preview: true });
// @ts-expect-error direct actions cannot accept a confirmation hash
bookingTools.update({ guests: 4 }, { context: guest, hash: 'old' });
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
const price = z.object({ total: z.int() });
const pricing = createAgent({ model });
const optionalSchema: { output?: typeof price } = {};
// @ts-expect-error a typed answer needs an actual schema
pricing.run<typeof price>('price');
// @ts-expect-error an optional schema cannot guarantee a typed answer
pricing.run('price', optionalSchema);
const plain = await pricing.run('price');
if (plain.status === 'completed') plain.output.trim();
const typed = await pricing.run('price', { output: price });
const _total: number | undefined = typed.status === 'completed' ? typed.output.total : undefined;
// @ts-expect-error preserve the inferred schema
void typed.output?.unknown;
const version = '1';
const tools = bookingTools;
function storageFor(_context: typeof guest) {
  return storage;
}
createMcpServer({
  name: 'venue',
  tools,
  storage: storageFor,
  version,
  async approve(offer) {
    offer.summary.toUpperCase();
    offer.threadId.toUpperCase();
    offer.context.current();
    // @ts-expect-error Approval details are only available on the pending result.
    void offer.interrupt;
    return false;
  },
});

// @ts-expect-error agents require a model
createAgent({ tools, version });
const { update } = tools;
update({ guests: 3 }, { ...access, version, approvalTimeoutMs: 60_000 });
update({ actionId: 'id', action: 'approve', ...access, version });
update({ actionId: 'id', action: 'reject', ...access });
update.restore('thread', { ...access, version });
// @ts-expect-error actions are callable
update.run({ actionId: 'id', action: 'approve' }, access);
// @ts-expect-error the adapter is internal
update.managed(version);
// @ts-expect-error named proposals are not questions
shared.run({ name: 'update', args: { guests: 3 } }, access);
// @ts-expect-error no separate options for decisions
shared.run({ actionId: 'id', action: 'approve' }, access);
// @ts-expect-error only proposals can set the approval window
update({ actionId: 'id', action: 'approve', ...access, approvalTimeoutMs: 60_000 });
// @ts-expect-error decision needs authenticated context
update({ actionId: 'id', action: 'approve', storage });
// @ts-expect-error past tense is not an operation
update({ actionId: 'id', action: 'approved', ...access });
// @ts-expect-error a decision cannot skip approval
update({ actionId: 'id', action: 'approve', preview: false, ...access });
// @ts-expect-error action handlers require scoped storage
shared.handle(request, { context: guest });
// @ts-expect-error approval endpoints still require context
shared.handle(request);
// @ts-expect-error read-only agents cannot approve changes
agent.run({ actionId: 'id', action: 'approve', context: { allowed: true }, storage });
const draft = await createAgent({ model }).run('Add two guests', {
  output: bookingTools.update.inputSchema,
  ephemeral: { guests: 2 },
});
if (draft.status === 'completed') draft.output.guests.toFixed();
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
const dynamic = createAgent({ model, tools: registry, version });
dynamic.restore('id', { storage });
const pendingDynamic = await dynamic.run('Change my booking', { storage });
if (pendingDynamic.status === 'pending') {
  dynamic.run({ actionId: pendingDynamic.actionId, action: 'approve', storage });
  dynamic.run({ actionId: pendingDynamic.actionId, action: 'reject', storage });
}
// @ts-expect-error decisions always require scoped storage
dynamic.run({ actionId: 'id', action: 'approve' });
// @ts-expect-error actions need a contract version
createAgent({ model, tools });
// @ts-expect-error a read-only registry needs a model
createAgent({ tools: { tables }, version });
// @ts-expect-error guests must be numeric
update({ guests: '3' }, access);
// An application can assemble a read-only registry at runtime.
createAgent({ model, tools: registry }).run('Tonight?');
const mixed = { single: registry.single };
createAgent({ model, tools: mixed, version }).restore('id', { storage });

// Supplying just the context leaves the registry dynamic.
const contextual = createAgent<typeof guest>({ model, tools, version });
contextual.restore('id', access);
const explicit = createAgent<typeof guest, typeof tools>({ model, tools, version });
explicit.restore('id', access);
// @ts-expect-error a known action needs a version even with explicit types
createAgent<typeof guest, typeof tools>({ model, tools });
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
const _draft: Promise<{ output?: string | { quantity: number } }> = createAgent({ model, tools: { stock } }).run(
  'Draft',
  {
    output: stock.outputSchema,
  },
);
tables.inputSchema.safeParse({ guests: 4 });

const approvedOnly = tool({
  id: 'reserve',
  description: 'Reserve seats',
  inputSchema: z.object({ seats: z.int() }),
  outputSchema: z.string(),
  preview: ({ seats }) => ({ revision: '1', summary: 'Reserve?', changes: { seats } }),
  execute({ seats }, { revision, actionId }) {
    if (!actionId) throw new Error('Missing approval');
    return [seats.toFixed(), revision.toUpperCase(), actionId.toUpperCase()].join('/');
  },
});
// @ts-expect-error Only explicit immediate calls can omit storage.
approvedOnly({ seats: 2 });
approvedOnly({ seats: 2 }, { storage });
tables({ guests: 2 }, { signal: request.signal, logger: console });
