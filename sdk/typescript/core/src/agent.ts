import type { Result, Interrupt } from './result.js';
import type { z } from 'zod';
import { tokenCount, usage, decisionInput, verdict, type DecisionProvider } from './decisions.js';
import type { JSONValue, LanguageModelV4 } from '@ai-sdk/provider';
import { modelRequest, modelResponse, type Call, type Image, type Inference } from './provider.js';
import { serve } from './http.js';
import { handlers } from './tool.js';
import { conversation, type ThreadStorage } from './thread.js';
import type { Read, Access, Action } from './tool.js';

type Decision = { interruptId: string; approved: boolean };
type Operation =
  | { op: 'run'; question: string }
  | { op: 'resume'; decision: Decision }
  | { op: 'restore' }
  | { op: 'propose'; proposal: { name: string; args: unknown } };
type Controls<O extends z.ZodObject = z.ZodObject> = {
  instructions?: string;
  ephemeral?: Record<string, JSONValue>;
  prior?: readonly (readonly [string, string])[];
  images?: readonly Image[];
  output?: O;
  tokenBudget?: number;
  signal?: AbortSignal;
  onProgress?: (stage: string) => void;
};
type RunAccess<C, Options = Controls> = object extends C
  ? [options?: Options & { context?: C }]
  : [options: Options & { context: C }];
type Command =
  | { preview: Call }
  | { lookup: string; idempotencyKey: string }
  | { claim: true }
  | { execute: Call; expectedVersion: string; idempotencyKey: string }
  | { interrupt: Interrupt }
  | { empty: true }
  | Inference
  | { read: Call }
  | { complete: string; status?: Result['actionStatus'] }
  | { stop: 'error' | 'max_steps' | 'limit' | 'thread_conflict' | 'outcome_unknown' };

type AgentOptions<C extends object> = {
  version?: string;
  storage?: ThreadStorage;
  model: (LanguageModelV4 | Pick<LanguageModelV4, 'doGenerate'>) & { decide?: DecisionProvider };
  decide?: DecisionProvider | LanguageModelV4;
  tools?: Record<string, Read<C> | Action<C>>;
};

type WithoutModel<C extends object> = Required<Pick<AgentOptions<C>, 'tools' | 'storage' | 'version'>>;
type Runtime<C extends object> = ReturnType<typeof runtime<C>>;
type DirectThread<C extends object> = Omit<ReturnType<Runtime<C>['thread']>, 'run'>;
export function createAgent<C extends object = object>(
  options: WithoutModel<C> & { model?: never },
): { thread: (options?: { id?: string }) => DirectThread<C> };
export function createAgent<C extends object = object>(
  options: AgentOptions<C>,
): Pick<Runtime<C>, 'thread' | 'handle' | 'run'>;
export function createAgent<C extends object = object>(options: AgentOptions<C> | WithoutModel<C>) {
  const { thread, handle, run } = runtime(options);
  if (!('model' in options))
    return {
      thread(args?: { id?: string }) {
        const { id, propose, restore, resume } = thread(args);
        return { id, propose, restore, resume };
      },
    };
  return { thread, handle, run };
}

export function createProposals<C extends object>(options: WithoutModel<C>) {
  return runtime(options).propose;
}

function runtime<C extends object>({
  model,
  decide = model?.decide,
  tools = {},
  storage,
  version,
}: Partial<AgentOptions<C>>) {
  const catalog = new Map(Object.entries(tools));
  const actions = new Map<string, Action<C>>();
  for (const [name, tool] of Object.entries(tools)) {
    if (!(handlers in tool)) continue;
    if (!storage || !version?.trim()) throw new TypeError('Actions need storage and a version');
    actions.set(name, tool);
    if (tool[handlers].inChat) {
      const alias = 'preview_' + name;
      if (catalog.has(alias)) throw new TypeError('Duplicate tool name');
      catalog.set(alias, tool);
    }
  }
  function action(name: string, context: C) {
    const tool = actions.get(name);
    if (!tool?.allowed(context)) throw new Error('Access denied');
    return tool[handlers];
  }
  const names = (context: C) => [...catalog].filter(([, t]) => t.allowed(context)).map(([n]) => n);
  async function drive(
    question: string,
    context: C,
    controls: Controls = {},
    session?: { open: { tools: string[] }; save: (row: unknown) => Promise<void> },
  ): Promise<Result> {
    let total: number | undefined = 0;
    const { tokenBudget, onProgress } = controls;
    let { signal } = controls;
    if (tokenBudget !== undefined && !tokenCount(tokenBudget)) throw new TypeError('Invalid token budget');
    const { Turn } = await import('../dist/turn.js');
    const images: Image[] = [];
    let imageBytes = 0;
    for (const { mediaType, data } of controls.images ?? []) {
      if (!(data instanceof Uint8Array)) throw new TypeError('Invalid or oversized image');
      imageBytes += data.byteLength;
      if (!Turn.image(mediaType, data.byteLength, imageBytes, images.length + 1))
        throw new TypeError('Invalid or oversized image');
      images.push({ mediaType, data: new Uint8Array(data) });
    }
    let output: unknown;
    const questionBytes = new TextEncoder().encode(question).length;
    async function loop(): Promise<Result> {
      const turn = new Turn();
      let prepared: Awaited<ReturnType<Action<C>[typeof handlers]['prepare']>> | undefined;
      const { instructions, ephemeral, prior } = controls;
      const open = session?.open ?? null;
      let input: unknown =
        instructions === undefined && ephemeral === undefined && prior === undefined
          ? open
          : { open, guidance: { instructions, ephemeral, prior } };
      try {
        for (;;) {
          signal?.throwIfAborted();
          if (session && JSON.stringify(names(context)) !== JSON.stringify(session.open.tools))
            throw new Error('Access denied');
          const cmd: Command & { save?: unknown } = JSON.parse(turn.step(JSON.stringify(input)));
          if (cmd.save) await session!.save(cmd.save);
          if ('lookup' in cmd) {
            const lookup = action(cmd.lookup, context).reconcile;
            input = await lookup({ context, idempotencyKey: cmd.idempotencyKey });
            continue;
          }
          if ('claim' in cmd) {
            // Settle the durable claim even if the client disconnected while saving it.
            input = { saved: true, now: Date.now(), cancelled: signal?.aborted };
            signal = undefined;
            continue;
          }
          if ('empty' in cmd) return { finishReason: 'completed', text: null };
          if ('interrupt' in cmd) return { finishReason: 'interrupted', text: null, interrupt: cmd.interrupt };
          if ('preview' in cmd) {
            prepared = await action(cmd.preview.name, context).prepare(cmd.preview.args, context);
            input = { terms: prepared.terms, now: Date.now() };
            continue;
          }
          if ('execute' in cmd) {
            if (!prepared) throw new Error('Missing preview');
            input = await prepared.commit({
              context,
              expectedVersion: cmd.expectedVersion,
              idempotencyKey: cmd.idempotencyKey,
            });
            continue;
          }
          if ('complete' in cmd)
            return {
              finishReason: 'completed',
              text: cmd.complete,
              ...(output !== undefined && { output }),
              ...(cmd.status && { actionStatus: cmd.status }),
            };
          if ('stop' in cmd) return { finishReason: cmd.stop, text: null };
          if ('read' in cmd) {
            onProgress?.('read');
            signal?.throwIfAborted();
            const tool = catalog.get(cmd.read.name)!;
            if (!('invoke' in tool)) throw new Error('Expected a read');
            input = { result: await tool.invoke(cmd.read.args, context) };
            continue;
          }
          if (cmd.history.some(({ call }) => !catalog.get(call.name)?.allowed(context)))
            throw new Error('Access denied');
          if ('call' in cmd && !catalog.get(cmd.call.name)?.allowed(context)) throw new Error('Access denied');
          const visible =
            'generate' in cmd ? new Map([...catalog].filter(([, tool]) => tool.allowed(context))) : catalog;
          const { options, bytes } = modelRequest(cmd, question, visible, actions, images, controls.output);
          const review = 'review' in cmd ? decide : undefined;
          if (typeof review === 'function' && images.length) return { finishReason: 'error', text: null };
          const decision =
            typeof review === 'function'
              ? { request: decisionInput(options.prompt, 'answer' in cmd), send: review }
              : undefined;
          const size = decision ? new TextEncoder().encode(JSON.stringify(decision.request)).length : bytes;
          signal?.throwIfAborted();
          if (!Turn.allows(questionBytes, size, total, tokenBudget)) return { finishReason: 'limit', text: null };
          onProgress?.('generate' in cmd ? 'generate' : 'review');
          signal?.throwIfAborted();
          if (!model) throw new Error('Unexpected inference');
          if (decision) {
            const result = await decision.send(decision.request, signal);
            total = usage(total, result?.tokens);
            input = verdict(result?.answers);
            continue;
          }
          const result = await (review && typeof review !== 'function' ? review : model).doGenerate({
            ...options,
            abortSignal: signal,
          });
          total = usage(total, usage(result.usage?.inputTokens?.total, result.usage?.outputTokens?.total));
          if (images.length && result.warnings?.some(w => w.type === 'unsupported' && /image|file/i.test(w.feature)))
            return { finishReason: 'error', text: null };
          const response = modelResponse(cmd, result, visible);
          if (controls.output && 'generate' in cmd && !response) return { finishReason: 'error', text: null };
          if (controls.output && response && typeof response === 'object' && typeof response.text === 'string') {
            try {
              output = controls.output.parse(JSON.parse(response.text));
              response.text = JSON.stringify(output);
            } catch {
              return { finishReason: 'error', text: null };
            }
          }
          input = response;
        }
      } finally {
        turn.free();
      }
    }
    const result = await loop();
    return total === undefined ? result : { ...result, totalTokens: total };
  }
  function thread(id?: string, signal?: AbortSignal) {
    const row = conversation(storage, id);
    async function request(operation: Operation, context: C, controls: Controls = { signal }) {
      const question = operation.op === 'run' ? operation.question : '';
      return row.locked(async (saved, fresh, save) => {
        const tools = names(context);
        const open = {
          id: row.id,
          saved,
          fresh,
          ...operation,
          tools,
          version,
          actions: Object.fromEntries(
            tools.filter(n => actions.has(n)).map(n => [n, actions.get(n)![handlers].inChat]),
          ),
          now: Date.now(),
          nextId: crypto.randomUUID(),
        };
        const result = await drive(question, context, controls, { open, save });
        return row.saved ? { ...result, threadId: row.id } : result;
      });
    }
    return {
      id: row.id,
      propose: (name: string, args: unknown, ...[options]: Access<C>) =>
        request({ op: 'propose', proposal: { name, args } }, options?.context as C),
      run: <O extends z.ZodObject = z.ZodObject>(question: string, ...[options]: RunAccess<C, Controls<O>>) =>
        request({ op: 'run', question }, options?.context as C, options) as Promise<Result<z.output<O>>>,
      resume: ({ interruptId, approved }: Decision, ...[options]: Access<C>) =>
        request({ op: 'resume', decision: { interruptId, approved } }, options?.context as C),
      restore: (...[options]: Access<C>) => request({ op: 'restore' }, options?.context as C),
    };
  }
  return {
    async propose(
      name: string,
      args: unknown,
      context: C,
      approve: (offer: Interrupt & { threadId: string; context: C }) => Promise<boolean>,
      signal: AbortSignal,
    ) {
      const session = thread(undefined, signal);
      const offer = await session.propose(name, args, { context });
      if (!offer.interrupt) return offer;
      const interruptId = offer.interrupt.interruptId;
      const approved = await approve({ ...offer.interrupt, threadId: session.id, context });
      if (typeof approved !== 'boolean') throw new TypeError('Expected a host decision');
      return session.resume({ interruptId, approved }, { context });
    },
    thread: ({ id }: { id?: string } = {}) => thread(id),
    handle(
      request: Request,
      ...[options]: RunAccess<C, Pick<Controls, 'tokenBudget' | 'instructions' | 'ephemeral' | 'prior'>>
    ) {
      const context = options?.context as C;
      return serve(request, async (input, signal, onProgress) => {
        if (input.threadId && !storage) return { finishReason: 'thread_conflict', text: null };
        if ('question' in input && !storage) return drive(input.question, context, { ...options, signal, onProgress });
        const session = thread(input.threadId, signal);
        if ('question' in input)
          return session.run(input.question, {
            context,
            ...options,
            signal,
            onProgress,
          });
        if ('restore' in input) return session.restore({ context });
        return session.resume(input, { context });
      });
    },
    run: <O extends z.ZodObject = z.ZodObject>(question: string, ...options: RunAccess<C, Controls<O>>) =>
      (actions.size
        ? thread().run(question, ...options)
        : drive(question, options[0]?.context as C, options[0])) as Promise<Result<z.output<O>>>,
  };
}
