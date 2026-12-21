import * as v from 'valibot';
import { ToolKind, createAgent, tool } from '@agent-inside/core';
import { type Provider } from '@agent-inside/core/provider';
import { type RunOptions } from '@agent-inside/core/server';
import { type ToolContext } from '@agent-inside/core/tools';
import { z } from 'zod';

declare const provider: Provider;

const guests = z.object({ guests: z.int().min(1) });
async function findTables(input: { guests: number }) {
  return input.guests <= 4 ? ['7 pm'] : [];
}
const tables = tool({ description: 'Find tables', inputSchema: guests, execute: findTables });
tables({ guests: 4 }) satisfies Promise<string[]>;
// @ts-expect-error A scalar argument needs an adapter from the parsed object.
tool({ description: 'Find tables', inputSchema: guests, execute: (size: number) => [size] });

type Venue = { canRead: boolean; name: string };
// A caller can specify the read and context types without supplying an output schema.
const typedTables = tool<typeof guests, string[], Venue, string[]>({
  description: 'Find tables',
  inputSchema: guests,
  execute: findTables,
});
typedTables({ guests: 4 }, { context: { canRead: true, name: 'North' } }) satisfies Promise<string[]>;

// Without a schema the result comes from the handler, even with explicit type arguments.
const raw = tool<typeof guests, number, object, string>({
  description: 'Count guests',
  inputSchema: guests,
  execute: ({ guests }) => guests,
});
// @ts-expect-error A type argument alone cannot transform the handler result.
raw({ guests: 4 }) satisfies Promise<string>;

declare const formatGuests: boolean;
const count = tool({
  description: 'Count guests',
  inputSchema: guests,
  execute: input => input.guests,
  ...(formatGuests ? { outputSchema: z.number().transform(String) } : {}),
});
count({ guests: 4 }) satisfies Promise<string | number>;
// @ts-expect-error The conditional schema can transform the number into a string.
count({ guests: 4 }) satisfies Promise<number>;
// @ts-expect-error With no schema, the number reaches the caller unchanged.
count({ guests: 4 }) satisfies Promise<string>;

const venueTools = {
  venue: tool({
    description: 'Get venue name',
    enabled: user => user.canRead,
    execute: (_, { context }) => context.name,
  }),
} satisfies import('@agent-inside/core').Tools<Venue>;
venueTools.venue({}, { context: { canRead: true, name: 'North' } }) satisfies Promise<string>;
// @ts-expect-error Inferring services must not make them optional.
venueTools.venue();

export const tools = {
  inventory: tool({
    kind: ToolKind.Read,
    description: 'Look up stock',
    inputSchema: z.object({ sku: z.string() }),
    execute: ({ sku }, { context }: ToolContext<{ count(sku: string): number }>) => context.count(sku),
  }),
};
tools.inventory({ sku: 'red' }, { context: { count: () => 1 } }) satisfies Promise<number>;
// @ts-expect-error A standalone read still needs its declared services.
tools.inventory({ sku: 'red' });
// @ts-expect-error Direct input is checked against the same schema.
tools.inventory({ sku: 1 }, { context: { count: () => 1 } });
const quoteChange = tool({
  description: 'Change party size',
  inputSchema: z.object({ guests: z.int() }),
  previewInChat: ({ guests }) => ({ revision: '1', summary: guests.toFixed(), changes: {} }),
  execute: ({ guests }, { expectedVersion }) => guests + expectedVersion.length,
});
// @ts-expect-error A shared preview is still an action, never a standalone read.
quoteChange({ guests: 2 });
export const options = { model: provider, tools };
function onEvent(event: import('@agent-inside/core').AgentEvent) {
  if (event.type === 'tool.completed') {
    event.durationMs.toFixed();
    event.name.toUpperCase();
    // @ts-expect-error Events contain no tool arguments.
    void event.args;
  }
  if (event.type === 'run.completed') {
    event.totalTokens?.toFixed();
    // @ts-expect-error Only the trusted result stream includes the RunResult.
    void event.result;
  }
  // @ts-expect-error Observers cannot change events.
  event.runId = 'changed';
}
export const agent = createAgent(options);
const context = { count: (_sku: string) => 12 };
const settings = { context };
const turn = await agent.run('stock?', { ...settings, onEvent });
turn.text.toUpperCase();
turn.usage.totalTokens?.toFixed();
// @ts-expect-error The inventory service is required.
agent.run('stock?', { ...settings, context: {} });
createAgent({ model: provider, tools });
// @ts-expect-error There is only one text field.
void turn.output;

import { createAgentClient } from '@agent-inside/core/client';
const endpoint = '/screen';
const replySchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('stock'), count: z.number() }),
  z.object({ kind: z.literal('ask'), question: z.string() }),
]);
export const screenClient = createAgentClient({ endpoint, replySchema });
declare const photo: File;
screenClient.send({ content: [{ type: 'image', data: photo }] });
// @ts-expect-error Raw bytes have no MIME type.
screenClient.send({ content: [{ type: 'image', data: new Uint8Array([1]) }] });
const screen = await screenClient.send('stock?', { body: { store: 'central' } });
// @ts-expect-error Private context is never a send option.
screenClient.send('stock?', { context: { store: 'central' } });
// @ts-expect-error A Date cannot represent a top-level JSON object.
createAgentClient({ endpoint, replySchema: z.object({}).transform(() => new Date()) });
if (screen.interrupt) screen.interrupt.summary.toUpperCase();
else if (screen.data.kind === 'stock') screen.data.count.toFixed();
else screen.data.question.toUpperCase();
interface Quote {
  message: string;
}
const quote = v.pipeAsync(
  v.object({ message: v.string() }),
  v.transformAsync(async (reply): Promise<Quote> => reply),
);
const answer = await createAgentClient({ endpoint, replySchema: quote }).send('quote?');
if (answer.finishReason === 'completed') answer.data.message.toUpperCase();
createAgentClient({ endpoint, replySchema: z.union([replySchema, z.object({ usage: z.string() })]) });
createAgentClient({ endpoint, replySchema: z.array(z.string()) });

const typed = agent.runStreamed('count', {
  ...settings,
  limits: { maxSteps: 2 },
  output: z.object({ total: z.number() }),
});
typed.toResponse({ serialize: ({ total }) => ({ count: total }) });
// @ts-expect-error Structured answers require an explicit public projection.
typed.toResponse();
// @ts-expect-error Projection must be synchronous.
typed.toResponse({ serialize: async value => value });
declare const incoming: Request;
agent.runStreamed(incoming, { ...settings }).toResponse();
// @ts-expect-error The host supplies services separately from the request.
agent.run(incoming);
// @ts-expect-error Streaming requires the same service context.
agent.runStreamed(incoming, { ...settings, context: {} });
const checked = await typed.result;
if (checked.finishReason === 'completed') {
  checked.output.total.toFixed();
  // @ts-expect-error No field that was not declared by the schema.
  void checked.output.count;
}
for await (const event of typed.events) {
  if (event.type === 'run.completed' && event.result.finishReason === 'completed') event.result.output.total.toFixed();
}
// @ts-expect-error Model output must be a schema.
agent.run('count', { ...settings, output: { total: 1 } });
// @ts-expect-error Interrupts require a locking store.
createAgent({ model: provider, execution: { interrupts: true, version: '1' } });

declare const threadId: string | undefined;
agent.handle(new Request('https://app.test'), { ...settings, threadId });
agent.thread({ id: threadId }).run('red', settings);
// @ts-expect-error Single turns cannot redirect to a stored conversation.
agent.runStreamed('red', { ...settings, threadId });
const misplaced = { ...settings, maxTokens: 0 };
// @ts-expect-error A top-level cap must not disappear through structural typing.
agent.run('red', misplaced);
const badRegistration = { model: provider, maxSteps: 1 };
// @ts-expect-error The registration cannot own step ceilings.
createAgent(badRegistration);
declare const conversations: Required<import('@agent-inside/core/server').ThreadStore>;
const storage = conversations;
const interrupts = { version: '1' } as const;
// @ts-expect-error Intermediate run storage has been removed.
createAgent({ model: provider, storage, version: '1', checkpoints: true });
// @ts-expect-error Supplying a version and locking store enables approvals.
createAgent({ model: provider, storage, version: '1', interrupts: true });
const decision = { interruptId: 'i', approved: false };
const shape = { output: z.object({ total: z.number() }) };
const ordinary = agent.thread();
// @ts-expect-error No durable approval.
ordinary.resume(decision);
const action = {
  description: 'reserve',
  inputSchema: z.object({}),
  preview: () => ({ summary: 'reserve?', revision: 'v1', changes: {} }),
  execute: () => 1,
} as const;
const protectedOptions = {
  ...options,
  tools: {
    ...tools,
    ...{ reserve: tool(action) },
  },
};
const approvalAgent = createAgent({ ...protectedOptions, storage, ...interrupts });
const approval = approvalAgent.thread();
const offer = await approval.run('change', { context });
if (offer.interrupt) {
  offer.finishReason satisfies 'interrupted';
  offer.interrupt.summary satisfies string;
  offer.threadId satisfies string;
}
if (offer.actionStatus === 'completed') offer.finishReason satisfies 'completed';
approvalAgent.handle(new Request('https://app.test'), { context, threadId });
function forward(...args: Parameters<typeof screenClient.send>) {
  return screenClient.send(...args);
}
forward('book');
forward(decision);
// @ts-expect-error Only the server selects the thread.
forward({ ...decision, threadId: 'other' });
// @ts-expect-error Decisions cannot carry extra application fields.
forward(decision, { body: {} });
// @ts-expect-error The thread's actions determine whether decisions are supported.
approvalAgent.handle(new Request('https://app.test'), { context, threadId, allowResume: true });
approval.resume(decision, { context });
approval.run('red', { context, ...shape });
// @ts-expect-error No run recovery API.
approval.recover('r', { context });
// @ts-expect-error Only an explicit decision can decline an approval.
approval.discard('r', { context });
approvalAgent.runStreamed('red', { ...settings, ...shape });
(await approvalAgent.run('red', { context })).threadId satisfies string;
const reopened = approvalAgent.thread({ id: 'id' });
reopened.pending({ context });
reopened.resume(decision, { context });
// @ts-expect-error Pending inspection requires the same context as execution.
reopened.pending();
const plain = {
  model: provider,
  tools: { stock: tool({ kind: ToolKind.Read, description: 'stock', inputSchema: z.object({}), execute: () => 1 }) },
};
// @ts-expect-error No approval configured.
createAgent(plain).thread().resume(decision);
// @ts-expect-error Versioned approvals require actions.
createAgent({ ...plain, storage, ...interrupts });
// @ts-expect-error No tool catalog.
createAgent({ model: provider, storage, ...interrupts });
// @ts-expect-error Approval belongs to the tool.
createAgent({ ...protectedOptions, storage, ...interrupts, requireApproval: true });
const all = createAgent({
  ...plain,
  tools: { ...plain.tools, reserve: tool(action) },
  storage,
  ...interrupts,
}).thread();
all.resume(decision);
const billing = { context };
const typedOptions = { ...billing, ...shape };
const scopeOptions = { ...billing, scope: ['removed'] };
const threadOptions = { ...billing, threadId: 't' };
const limited = { ...billing, limits: { tokenBudget: 100, maxSteps: 2 } };
approval.resume(decision, limited);
// @ts-expect-error A resumed action cannot request structured output through a variable.
all.resume(decision, typedOptions);
// @ts-expect-error Legacy scope options are unsupported.
approval.resume(decision, scopeOptions);
// @ts-expect-error The thread already owns its ID.
approval.resume(decision, threadOptions);

const misplacedBudget = { limits: { tokenBudget: 100 }, maxTokens: 0 };
// @ts-expect-error The app owns cumulative balances.
createAgent({ model: provider, budget: misplacedBudget });
// @ts-expect-error A run accepts only the remaining token count.
agent.run('red', { ...settings, budget: misplacedBudget });
export const sdkModel = 'example/model';
const retained = createAgent({
  storage,
  ...interrupts,
  model: sdkModel,
  tools: { stock: { tool: plain.tools.stock, retain: () => undefined }, reserve: tool(action) },
});
retained.thread().resume(decision);
declare const useSdk: boolean;
const scopedSdk = useSdk ? createAgent({ ...options, model: sdkModel }) : createAgent({ ...options, model: provider });
await scopedSdk.run('stock?', { ...settings });
// @ts-expect-error Switching models must preserve the service context.
scopedSdk.run('stock?');
// @ts-expect-error A single SDK model supplies its own tiers.
createAgent({ model: sdkModel, models: { routine: 'another' } });
// @ts-expect-error A direct reviewer cannot be silently discarded.
createAgent({ model: sdkModel, reviewer: provider });
createAgent({ model: 'example/model' }).run('hi', {
  limits: { tokenBudget: 100 },
});
const preset = {
  model: (await import('ai')).createGateway({ apiKey: 'test' }),
  models: { routine: 'a', reasoning: 'b', advanced: 'c' },
  decide: async () => undefined,
};

export function forwarded(options: import('@agent-inside/core/server').AgentOptions) {
  const agent = createAgent(options);
  return agent.run('red');
}

const staleSettings = { model: provider, onUsage() {} };
// @ts-expect-error Subscribe to run.completed for ledger totals.
createAgent(staleSettings);

export function optionsFor(id: string) {
  return { context: { id } };
}

import type { AgentOf, AgentInput } from '@agent-inside/core/server';
const injected: AgentOf<typeof options> = agent;
declare const input: AgentInput;
// @ts-expect-error The inferred agent still needs a service context.
injected.run(input);
injected.run(input, { ...settings });

// @ts-expect-error A transcript belongs to a request handler.
createAgent({ model: provider, transcript: {} });
// @ts-expect-error Misspelled ceilings must not silently disappear.
createAgent({ model: provider }).run('hi', { limits: { maxTokens: 2, maxStep: 1 } });
createAgent(plain)
  .thread()
  .run('stock', {
    context: { inventory: 1 },
    output: z.string(),
  });

const textSettings = settings;
injected.runStreamed(input, textSettings);

const typo = { model: provider, limits: { maxTokens: 100, maxStep: 1 } };
// @ts-expect-error A variable cannot add startup limits through another overload.
createAgent(typo);
const misplacedTranscript = { model: provider, transcript: {} };
// @ts-expect-error Only an HTTP handler accepts a transcript.
createAgent(misplacedTranscript);
// @ts-expect-error Unknown execution keys must not silently select a default TTL.
createAgent({ ...plain, storage, ...interrupts, ttl: 1 });
const historyOptions = { model: provider, storage } satisfies import('@agent-inside/core/server').AgentOptions;
createAgent(historyOptions).run('red');
createAgent({ model: provider, storage: conversations, version: undefined }).run('red');
const versioned = { storage, version: '1' };
const registered: import('@agent-inside/core/server').AgentStorage = versioned;
const stored = createAgent({ ...protectedOptions, ...registered });
(await stored.run('red', { context })).threadId satisfies string;
stored.thread().resume(decision, { context });
declare const uncertain: import('@agent-inside/core/server').AgentStorage;
const mixed = createAgent({ ...protectedOptions, ...uncertain });
(await mixed.run('red', { context })).threadId satisfies string | null;
// @ts-expect-error A versioned agent owns its history.
mixed.run('red', { context, prior: [] });
createAgent({ ...protectedOptions, ...uncertain }).handle(new Request('https://app.test'), {
  context,
  // @ts-expect-error A versioned request cannot opt out of a thread.
  threadId: null,
});
declare const readOnly: typeof options | (typeof options & typeof versioned);
// @ts-expect-error A read-only catalog cannot enable approvals in either branch.
createAgent(readOnly);
declare const optionalVersion: typeof options & Partial<typeof versioned>;
// @ts-expect-error Optional storage must still match the available tools.
createAgent(optionalVersion);
declare const mixedCatalog: (typeof plain | typeof protectedOptions) & typeof versioned;
// @ts-expect-error Every possible versioned catalog needs an action.
createAgent(mixedCatalog);

const projected = await injected.run('stock', { ...settings, ...shape });
if (projected.finishReason === 'completed') {
  // @ts-expect-error Response construction is synchronous.
  projected.toResponse({ serialize: async value => value });
}

createAgent({ model: provider, storage }) satisfies Pick<import('@agent-inside/core').Agent, 'thread'>;
export function forwardProtected(o: typeof options) {
  return createAgent(o).run('x', { ...settings, ...shape });
}
const invalidAuth = { ...options, execution: { ...interrupts, ttl: 1 }, storage };
// @ts-expect-error Versioned threads reject the same unknown execution keys.
createAgent({ ...options, storage, ...invalidAuth.execution });

interface Answer {
  count: number;
}
if (projected.finishReason === 'completed') {
  projected.toResponse({ serialize: ({ total }): Answer => ({ count: total }) });
  projected.toResponse({ serialize: ({ total }) => ({ report: { count: total, optional: undefined } }) });
  // @ts-expect-error A missing array item changes the meaning of a position.
  projected.toResponse({ serialize: () => [undefined] });
  // @ts-expect-error The envelope requires data.
  projected.toResponse({ serialize: () => undefined });
  // @ts-expect-error Nested asynchronous values cannot be serialized either.
  projected.toResponse({ serialize: value => ({ nested: Promise.resolve(value) }) });
}

(await ordinary.run('red', { context })).threadId satisfies string;
(await agent.run('red', settings)).threadId satisfies null;
const prior = [['Which bottle?', 'Red']] as const;
const history = { prior } satisfies RunOptions;
(await agent.run('red', { ...settings, ...history })).threadId satisfies null;
(await agent.runStreamed('red', { ...settings, prior }).result).threadId satisfies null;
// @ts-expect-error A thread already owns its history.
ordinary.run('red', { context, prior });
// @ts-expect-error History entries must be pairs.
agent.run('red', { ...settings, prior: [['Red']] });
const maybeTemporary: { threadId?: null } = {};
// @ts-expect-error Agent runs do not accept a thread ID.
(await agent.run('red', { ...settings, ...maybeTemporary })).threadId satisfies null;
// @ts-expect-error A thread always owns its ID.
ordinary.run<null>('red');
// @ts-expect-error A versioned agent requires a valid ID or a new thread.
approvalAgent.handle(new Request('https://app.test'), { ...settings, threadId: null });

import { toStandardJsonSchema } from '@valibot/to-json-schema';
const inventorySchema = v.pipe(
  v.object({ quantity: v.number() }),
  v.transform(value => String(value.quantity)),
);
// @ts-expect-error The validator alone lacks the model schema converter.
agent.run('stock', { ...settings, output: inventorySchema });
const inventoryResult = await agent.run('stock', { ...settings, output: toStandardJsonSchema(inventorySchema) });
if (inventoryResult.finishReason === 'completed') {
  inventoryResult.output.toUpperCase();
  // @ts-expect-error The parsed output has already been transformed.
  void inventoryResult.output.quantity;
}

interface InventoryCount {
  remaining: number;
}
const converted = toStandardJsonSchema(
  v.pipe(
    v.object({ count: v.number() }),
    v.transform(({ count }): InventoryCount => ({ remaining: count })),
  ),
);
const valibotStock = tool({
  kind: ToolKind.Read,
  description: 'stock',
  inputSchema: converted,
  execute(input) {
    // @ts-expect-error Only the transformed value reaches the handler.
    void input.count;
    return input.remaining.toFixed();
  },
});
createAgent({
  model: provider,
  tools: { valibotStock },
});

const arrayTool = { kind: ToolKind.Read, description: 'list', execute: () => 0 } as const;
// @ts-expect-error Tool inputs must be objects.
tool({ ...arrayTool, inputSchema: z.array(z.number()) });
// @ts-expect-error Handlers also require object-shaped results after validation.
tool({ ...arrayTool, inputSchema: z.object({ n: z.number() }).transform(({ n }) => [n]) });

const tiered = { ...preset.models, routine: 'example/small' };
createAgent({ model: tiered }).run('hi', { limits: { tokenBudget: 100 } });
const tieredProtected = createAgent({ ...options, model: tiered });
await tieredProtected.run('stock?', { ...settings });
// @ts-expect-error Adapter selection must not make the service context optional.
tieredProtected.run('stock?');
// @ts-expect-error A connected model already owns its tiers.
createAgent({ model: tiered, models: { advanced: 'other' } });

const stockChoices = createAgent({
  model: provider,

  tools: {
    stock: tool({
      kind: ToolKind.Read,
      description: 'Read stock',
      inputSchema: z.object({}),
      execute: (_, { context }: ToolContext<{ shop: string }>) => context.shop,
    }),
  },
});
stockChoices.run('Stock?', { context: { shop: 'a' } });
// @ts-expect-error A reply with private services still needs its context.
stockChoices.run('Stock?');
// @ts-expect-error Streaming on a thread must use the same context.
stockChoices.thread().runStreamed('Stock?', { context: { shop: 42 } });

// @ts-expect-error Inventory HTTP calls require a service context.
agent.handle(incoming);
agent.handle(incoming, { ...settings });

agent.run('stock', { context: async () => context, limits: { tokenBudget: context.count('credits') } });
// @ts-expect-error A refreshed context must provide the same services.
agent.run('stock', { context: async () => ({}) });

const widened: import('@agent-inside/core').Tools<object> = { reserve: tool(action) };
const dynamic = createAgent({ model: provider, tools: widened, storage, ...interrupts });
dynamic.thread().resume(decision);

const indexed: typeof plain.tools & Record<`action_${string}`, typeof protectedOptions.tools.reserve> = plain.tools;
const indexedThread = createAgent({ model: provider, tools: indexed, storage, ...interrupts }).thread();
indexedThread.resume(decision);

const selected = useSdk ? tool(action) : plain.tools.stock;
const conditional = createAgent({ model: provider, tools: { selected }, storage, ...interrupts });
const conditionalThread = conditional.thread();
conditionalThread.resume(decision);
createAgent({ model: provider, tools: { selected, reserve: tool(action) }, storage, ...interrupts })
  .thread()
  .resume(decision);

const scopedTools: import('@agent-inside/core').Tools<typeof context> = protectedOptions.tools;
const scopedThread = createAgent({
  model: provider,
  tools: scopedTools,
  storage,
  ...interrupts,
}).thread();
scopedThread.resume(decision, { context });
// @ts-expect-error A dynamic catalog must retain the required application context.
scopedThread.resume(decision);
// @ts-expect-error Resume uses the stored proposal without a new prompt.
scopedThread.resume(decision, { context, instructions: 'retry' });
