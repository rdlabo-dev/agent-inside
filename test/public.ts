import { createAgent, memoryStorage } from '@agent-inside/core';
import { openai } from '@ai-sdk/openai';
import { google } from '@ai-sdk/google';
import type { JSONValue, LanguageModelV4 } from '@ai-sdk/provider';
import { booking, tables } from './tools.ts';

declare const model: LanguageModelV4;
const tiers = { routine: model, reasoning: model, advanced: model };
createAgent({ model: tiers });
declare const configured: LanguageModelV4 | typeof tiers;
createAgent({ model: configured });
// @ts-expect-error a configured model must be narrowed to three tiers before passing a router
createAgent({ model: configured, router: model });
// @ts-expect-error routing needs all three models
createAgent({ model: { routine: model, advanced: model } });
createAgent({
  model: { routine: openai('gpt-4.1-nano'), reasoning: model, advanced: model },
  router: google('gemini-2.5-flash'),
  tools: { tables },
});
// @ts-expect-error a single model has no tiers to route between
createAgent({ model, router: model });
// @ts-expect-error review providers were removed
createAgent({ model, reviewer: model });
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
const server = createMcpServer({
  name: 'venue',
  version: '1',
  title: 'Venue',
  toolOptions: { tables: { title: 'Availability', annotations: { openWorldHint: false } } },
  description: 'Check availability',
  icons: [{ src: 'https://example.org/icon.png' }],
  websiteUrl: 'https://example.org',
  tools: { tables, booking },
  storage: () => storage,
});
declare const request: Request;
server.handle(request, { context: { allowed: true } });
// @ts-expect-error private reads require host context
server.handle(request);

import { bookingTools } from './booking.ts';
import type {
  AgentError,
  Compression,
  CompressionGoal,
  LogEntry,
  ProgressStage,
  Read,
  AgentPlugin,
  BeforeGenerateInput,
  BeforeGenerateOutput,
  PluginRead,
  PluginTool,
  Restored,
  StreamEvent,
  StreamResult,
  ThreadStorage,
  ToolServices,
  Usage,
  Result,
} from '@agent-inside/core';
// Match both ways so consumers catch removed cases as well as new ones.
type Same<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type Check<T extends true> = T;
type _Status = Check<
  Same<Result['status'], 'completed' | 'pending' | 'executed' | 'rejected' | 'not_executed' | 'outcome_unknown'>
>;
type _Event = Check<Same<StreamEvent['type'], 'progress' | 'text' | 'reset'>>;
type _Stage = Check<Same<ProgressStage, 'compress' | 'generate' | 'tool' | 'read' | 'preview'>>;
type _Reason = Check<Same<AgentError['reason'], 'error' | 'limit' | 'max_steps' | 'thread_conflict'>>;
type _Limit = Check<Same<AgentError['limitReason'], 'request_size' | 'token_budget' | undefined>>;

const selector = {
  id: 'lookup',
  hooks: {
    beforeGenerate(input): BeforeGenerateOutput | undefined {
      input satisfies BeforeGenerateInput;
      const { question, step, tools, getReads, answerOnly } = input;
      [question, step, answerOnly] satisfies [string, number, boolean];
      tools satisfies readonly PluginTool[];
      const reads = getReads() satisfies readonly PluginRead[];
      if (!reads.length) return { activeTools: tools.map(tool => tool.name) };
      const read = reads[0];
      const tuple = read.tool.outputSchema?.prefixItems;
      if (Array.isArray(tuple)) tuple.length satisfies number;
      [read.args, read.result] satisfies [JSONValue, JSONValue];
      // @ts-expect-error the host owns the lookup result
      read.result = null;
      // @ts-expect-error the host owns the offered tool definitions
      tools[0].description = 'changed';
      // @ts-expect-error only public definitions, never executable tools
      read.tool.execute(read.args);
      return { context: question, notes: [{ readIndex: 0, text: read.tool.name }] };
    },
  },
} satisfies AgentPlugin;
const observe = {
  id: 'observe',
  hooks: {
    beforeGenerate({ step }) {
      step satisfies number;
    },
  },
} satisfies AgentPlugin;
createAgent({ model, plugins: [selector, observe] });
// @ts-expect-error plugins require hooks
createAgent({ model, plugins: [{ id: selector.id }] });
// @ts-expect-error plugins run synchronously
createAgent({ model, plugins: [{ ...selector, hooks: { beforeGenerate: async () => ({ context: 'hint' }) } }] });
// @ts-expect-error notes require the position of a fresh read
createAgent({ model, plugins: [{ ...selector, hooks: { beforeGenerate: () => ({ notes: [{ text: 'hint' }] }) } }] });

const storage: ThreadStorage = memoryStorage();
const goal: CompressionGoal = { goal: 'Dinner', constraints: ['Four guests'] };
const compressionNotes: Compression = { messageId: 2, version: 1, summary: 'Earlier', goals: [goal] };
const row = await storage.load('thread');
const _summary: string | undefined = row?.compression?.summary;
for (const entry of row?.compression?.goals ?? []) {
  entry.goal satisfies string;
  entry.constraints satisfies string[];
}
for (const lookup of row?.messages[0]?.tools ?? []) {
  lookup.name satisfies string;
  lookup.toolId satisfies string | undefined;
  lookup.input satisfies Record<string, unknown>;
  JSON.stringify(lookup.output);
}
declare const log: LogEntry;
log.durationMs.toFixed();
log.classification?.toUpperCase();
log.compressionOutcome?.toUpperCase();
log.confidence?.toFixed();
const _saved: Promise<boolean> = storage.save(
  'thread',
  {
    state: '{}',
    messages: [],
    compression: compressionNotes,
    version: 0,
  },
  [],
);
const reader = createAgent({ model, limits: { maxSteps: 10 } });
// @ts-expect-error the step count must be a number
createAgent({ model, limits: { maxSteps: '2' } });
const threadId = 'thread';
const newThreadId = crypto.randomUUID();
reader.run('Table for four?', { newThreadId, storage });
reader.stream('Table for four?', { newThreadId, storage });
// @ts-expect-error a chosen first ID requires storage
reader.run('Table for four?', { newThreadId });
// @ts-expect-error creation and continuation are mutually exclusive
reader.stream('Table for four?', { newThreadId, threadId, storage });
reader.run('What about six?', { threadId, storage });
// @ts-expect-error only agent creation sets the generation limit
reader.run('What about six?', { limits: { maxSteps: 2 } });
const streamed = reader.stream('What about six?', { threadId, storage });
for await (const event of streamed.stream) {
  const _ev: StreamEvent = event;
  if (_ev.type === 'progress') {
    _ev.stage satisfies ProgressStage;
    _ev.description satisfies string | undefined;
  } else if (_ev.type === 'text') {
    _ev.text satisfies string;
  } else {
    _ev.type satisfies 'reset';
  }
}
const _events: StreamEvent[] = [
  { type: 'progress', stage: 'generate' },
  { type: 'progress', stage: 'tool', description: 'Check availability' },
  { type: 'text', text: 'Open' },
  { type: 'reset' },
];
await streamed.close();
const _savedResult: Result = { status: 'completed', output: 'ok' };
const _cached: Restored = { ..._savedResult, threadId, history: [] };
const _empty: Restored = { status: null, threadId, history: [] };
const _mock: StreamResult = { stream: streamed.stream, result: Promise.resolve(_savedResult), close: streamed.close };
const counts: Usage = (await streamed.result).usage;
(await reader.run('Again')).usage.requests satisfies number;
counts.requests satisfies number;
counts.totalTokens satisfies number | undefined;
// @ts-expect-error run does not accept onProgress
reader.run('What about six?', { onProgress() {} });
// @ts-expect-error stream does not accept onProgress
reader.stream('What about six?', { onProgress() {} });
const savedChat = await reader.restore(threadId, { storage });
savedChat.usage.requests satisfies number;
const _message: { role: 'user' | 'assistant'; content: string } = savedChat.history[0];
// @ts-expect-error only the documented text fields are guaranteed to be strings
const _textRecords: Record<string, string>[] = savedChat.history;
savedChat.history satisfies JSONValue;
// @ts-expect-error the values of a restored message can include non-text data
Object.values(savedChat.history[0]).map(value => value.trim());
// @ts-expect-error the SDK owns additional message fields
savedChat.history[0]['extra'] = 1;
// @ts-expect-error restore always requires scoped storage
reader.restore(threadId);
declare const saved: { threadId?: string; storage: ThreadStorage };
reader.run('Continue', saved);
reader.run('How many?', { threadId: Math.random() ? threadId : undefined, storage });
// @ts-expect-error the question is always a string
reader.run({ threadId, question: 'Four' }, { storage });
// @ts-expect-error a follow-up needs scoped storage even for reads
reader.run('Four', { threadId });
// @ts-expect-error callers cannot inject history on the first turn
reader.run('Four', { history: [['When?', 'Tonight']] });
// @ts-expect-error callers cannot inject history on a follow-up
reader.run('Four', { threadId, storage, history: [] });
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
  shared.run({ actionId: pending.actionId, action: 'approve', ...access, history: [] });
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
(await bookingTools.update({ guests: 4 }, { context: guest, preview: false })).text satisfies string;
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
const restoredPrice = await pricing.restore(threadId, { storage, output: price });
if (restoredPrice.status === 'completed') restoredPrice.output.total satisfies number;
if (savedChat.status === 'completed') savedChat.output satisfies string;
// @ts-expect-error an optional schema cannot guarantee a typed or a plain answer
pricing.restore(threadId, { storage, ...optionalSchema });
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
  approve(offer) {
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
createAgent({ model, tools: { tables }, timeZone: 'UTC' }).run('Which?', {
  timeZone: 'Asia/Tokyo',
  instructions: 'Use JPY',
  ephemeral: { day: 'Tonight' },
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
    if (actionId) {
      // @ts-expect-error An immediate managed write also receives an ID.
      revision.toUpperCase();
    }
    if (!revision || !actionId) throw new Error('Missing approval');
    return [seats.toFixed(), revision.toUpperCase(), actionId.toUpperCase()].join('/');
  },
});
// @ts-expect-error Only explicit immediate calls can omit storage.
approvedOnly({ seats: 2 });
let proposed = await approvedOnly({ seats: 2 }, { storage });
if (proposed.status === 'outcome_unknown') proposed.actionId satisfies string;
if (proposed.status === 'pending') {
  proposed.changes.seats.toFixed();
  for (const key of Object.keys(proposed.changes)) void proposed.changes[key];
  // @ts-expect-error Unknown fields require narrowing.
  proposed.changes.price.toFixed();
  proposed = await approvedOnly({ actionId: proposed.actionId, action: 'approve', storage });
  if (proposed.status === 'pending') proposed.changes.seats.toFixed();
}
tables({ guests: 2 }, { signal: request.signal, logger: console });

// The host supplies one context for every tool it registers.
const privateTools = { booking, update };
const caller: ToolServices<typeof privateTools> = { ...guest, allowed: true };
// @ts-expect-error an explicit host contract must satisfy all registered tools
createAgent<typeof guest>({ model, tools: privateTools, version });
const combined = createAgent({ model, tools: privateTools, version });
createAgent({ model, tools: { update, booking }, version }).handle(request, { context: caller, storage });
combined.run('Change my booking', { context: caller, storage });
combined.run({ actionId: 'id', action: 'approve', context: caller, storage });
// @ts-expect-error missing read permission
combined.handle(request, access);
// @ts-expect-error missing change service
combined.restore(threadId, { context: { allowed: true }, storage });
// @ts-expect-error approval needs the full context
combined.run({ actionId: 'id', action: 'reject', ...access });
const reads = { mine: bookingTools.booking, booking };
createAgent({ model, tools: reads }).run('When?', { context: caller });
// @ts-expect-error questions need permissions for both reads
createAgent({ model, tools: reads }).run('When?', { context: guest });
booking({}, { context: { allowed: true }, storage });
const combinedServer = createMcpServer({
  name: 'venue',
  version,
  tools: { update, booking },
  storage(context) {
    context.current();
    // @ts-expect-error storage sees exactly the declared requirements
    void context.other;
    return storage;
  },
  async approve({ context }) {
    // @ts-expect-error no other services are available
    void context.other;
    return context.allowed && context.canChange;
  },
});
combinedServer.handle(request, { context: caller });
// @ts-expect-error missing read permission
combinedServer.handle(request, { context: guest });
declare const host: Parameters<typeof combinedServer.register>[0];
combinedServer.register(host, { context: caller });
// @ts-expect-error registration also needs the full context
combinedServer.register(host, { context: { allowed: true } });
createMcpServer<typeof caller>({ name: 'venue', version, tools: reads }).handle(request, { context: caller });
declare const byName: Record<string, typeof booking | typeof bookingTools.booking>;
createAgent({ model, tools: byName }).run('When?', { context: caller });
// @ts-expect-error dictionary entries can require both services
createAgent({ model, tools: byName }).run('When?', { context: guest });
declare const selected: { mine: typeof bookingTools.booking } | { booking: typeof booking };
// @ts-expect-error either set of tools may be active
createAgent({ model, tools: selected }).run('When?', { context: guest });
declare const alternative: import('@agent-inside/core').Read<{ a: string } | { b: string }>;
createAgent({ model, tools: { alternative } }).run('When?', { context: { a: 'a' } });
declare const incompatible: import('@agent-inside/core').Read<{ allowed: string }>;
// @ts-expect-error one value cannot be both boolean and string
createAgent({ model, tools: { booking, incompatible } }).run('When?', { context: { allowed: true } });

const scopedServer = createMcpServer({
  name: 'venue',
  version,
  tools: privateTools,
  storage: (_context: { owner: string }) => storage,
  async approve({ context }) {
    return context.allowed && context.canChange && !!context.owner;
  },
});
scopedServer.handle(request, { context: { ...caller, owner: 'me' } });
// @ts-expect-error storage needs the authenticated owner as well
scopedServer.handle(request, { context: caller });
createAgent({ model, tools: {} }).run('Hello');

// @ts-expect-error an explicit MCP context cannot omit read permission
createMcpServer<typeof guest>({ name: 'venue', version, tools: reads });
const readServer = createMcpServer({ name: 'venue', version, tools: reads });
readServer.handle(request, { context: caller });
// @ts-expect-error reads require the booking service as well
readServer.handle(request, { context: { allowed: true } });
const emptyServer: ReturnType<typeof createMcpServer> = createMcpServer({ name: 'venue', version, tools: {} });
emptyServer.handle(request);
emptyServer.register(host);

// A loosely typed host callback must not erase the tools' requirements.
type UncheckedContext = ReturnType<typeof JSON.parse>;
declare const looseStorage: (context: UncheckedContext) => ThreadStorage;
const looseServer = createMcpServer({
  name: 'venue',
  version,
  tools: privateTools,
  storage: looseStorage,
  async approve({ context }) {
    // @ts-expect-error storage cannot add arbitrary services
    void context.other;
    return context.allowed;
  },
});
// @ts-expect-error a permissive storage adapter cannot make context optional
looseServer.handle(request);
looseServer.handle(request, { context: caller });

declare const loose: Read<UncheckedContext>;
// @ts-expect-error loose tools cannot remove other tools' permissions
createAgent({ model, tools: { booking, loose } }).run('When?');
export function withContext<C extends object>(x: Read<C>, context: C) {
  const wrap = createAgent<C>({ model, tools: { x } });
  wrap.run('When?', { context });
  createAgent({ model, tools: { x } }).run('When?', { context });
  createMcpServer({ name: 'venue', version, tools: { x } }).handle(request, { context });
  createMcpServer<C>({ name: 'venue', version, tools: { x } }).handle(request, { context });
}

declare const protectedTools: Record<string, Read<typeof guest> | import('@agent-inside/core').Action<typeof guest>>;
// @ts-expect-error a dynamic map of reads and actions still requires its context
createAgent({ model, tools: protectedTools, version }).run('When?');

export function withRegistry<C extends object, T extends Record<string, Read<C>>>(tools: T, context: C) {
  const wrap = createAgent<C, T>({ model, tools, version });
  wrap.run('When?', { context, storage });
}
