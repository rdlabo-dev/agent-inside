import type { Result, Interrupt } from './result.js';
import type { z } from 'zod';
import { loadTurn } from '#turn';
import { usage } from './usage.js';
import type { JSONValue } from '@ai-sdk/provider';
import { connect, type Model, type Reviewer, type Call, type Image, type Inference } from './provider.js';
import { serve } from './http.js';
import { handlers, type Read, type Access, type Action, type RunAccess } from './tool.js';
import { indexTools, type HasKnownAction, type Proposal, type Tools } from './catalog.js';
import { conversation, type ThreadStorage } from './thread.js';

type Decision = { actionId: string; approved: boolean };
type Operation =
  | { op: 'run'; question: string }
  | { op: 'resume'; decision: Decision }
  | { op: 'restore' }
  | { op: 'propose'; proposal: { name: string; args: unknown } };
function resumeOperation({ actionId, approved }: Decision): Operation {
  return { op: 'resume', decision: { actionId, approved } };
}

type HttpControls = {
  instructions?: string;
  ephemeral?: Record<string, JSONValue>;
  tokenBudget?: number;
};
type Cancellation = { signal?: AbortSignal };
type Controls<O extends z.ZodObject = z.ZodObject> = HttpControls &
  Cancellation & {
    images?: readonly Image[];
    output?: O;
    onProgress?: (stage: string) => void;
  };
type Initial<O extends z.ZodObject = z.ZodObject> = Controls<O> & { prior?: readonly (readonly [string, string])[] };

type Command =
  | { preview: Call }
  | { lookup: string; actionId: string }
  | { claim: true }
  | { execute: Call; revision: string; actionId: string }
  | { interrupt: Interrupt; actionId: string }
  | { empty: true }
  | Inference
  | { read: Call }
  | { complete: string; status?: never }
  | { complete: string; status: NonNullable<Result['actionStatus']>; actionId: string }
  | { stop: Exclude<Result['finishReason'], 'completed' | 'interrupted'> };

type ActionOptions<C extends object, T = Tools<C>> = {
  version: string;
  storage: ThreadStorage;
  tools: Tools<C> & T;
};
type ModelOptions = { model: Model; reviewer?: Reviewer };
type AgentOptions<C extends object, T = Tools<C>> = ModelOptions & Partial<ActionOptions<C, T>>;

type Runtime<C extends object> = ReturnType<typeof runtime<C>>;
type Thread<C extends object> = ReturnType<Runtime<C>['thread']>;
type ReadThread<C extends object> = Pick<Thread<C>, 'id' | 'run'>;
type Chat<C extends object, T = ReadThread<C>> = Pick<Runtime<C>, 'run' | 'handle'> & {
  thread(options?: { id?: string }): T;
};
type Direct<C extends object, T> = {
  run(proposal: Proposal<T>, ...options: RunAccess<C, Cancellation>): Promise<Result>;
  thread(options: { id: string }): Omit<Thread<C>, 'run'>;
};
type ChatThread<C extends object, T> = HasKnownAction<T> extends true ? Thread<C> : ReadThread<C> & Partial<Thread<C>>;
export function createAgent<C extends object = object, T extends Tools<C> = Tools<C>>(
  options: ActionOptions<C, T> & { model?: never } & (T extends Record<string, Read<C>> ? never : unknown),
): Direct<C, T>;
export function createAgent<C extends object = object, T extends Tools<C> = Tools<C>>(
  options: ModelOptions & ActionOptions<C, T>,
): Chat<C, ChatThread<C, T>>;
export function createAgent<C extends object = object, T extends Tools<C> = Tools<C>>(
  options: AgentOptions<C, T> & (HasKnownAction<T> extends true ? never : unknown),
): Chat<C>;
export function createAgent<C extends object = object>(options: AgentOptions<C> | ActionOptions<C>) {
  const model = 'model' in options ? options.model : undefined;
  if ('decide' in options || (model && 'decide' in model)) throw new TypeError('Use reviewer instead of decide');
  const { direct, thread, run, handle, hasActions } = runtime(options);
  if (model === undefined) {
    if (!hasActions) throw new TypeError('A model or action is required');
    return {
      run: direct,
      thread({ id }: { id: string }) {
        const { restore, resume } = thread({ id });
        return { id, restore, resume };
      },
    };
  }
  if (hasActions) return { thread, run, handle };
  return {
    run,
    handle,
    thread(options?: { id?: string }) {
      const { id, run } = thread(options);
      return { id, run };
    },
  };
}

function runtime<C extends object>({ model, reviewer, tools = {}, storage, version }: Partial<AgentOptions<C>>) {
  const prepare = model && connect(model, reviewer);
  const { catalog, actions } = indexTools(tools);
  if (actions.size && (!storage || !version?.trim())) throw new TypeError('Actions need storage and a version');

  function action(name: string, context: C) {
    const tool = actions.get(name);
    if (!tool?.allowed(context)) throw new Error('Access denied');
    return tool[handlers];
  }

  function visibleTools(context: C) {
    return [...catalog].filter(([, entry]) => entry.tool.allowed(context));
  }

  function names(context: C) {
    return visibleTools(context).map(([name]) => name);
  }

  async function drive(
    question: string,
    context: C,
    controls: Initial = {},
    session?: { open: { tools: string[] }; save: (row: unknown) => Promise<void> },
  ): Promise<Result> {
    if (typeof question !== 'string') throw new TypeError('Expected a question');
    let total: number | undefined = 0;
    const { tokenBudget, onProgress } = controls;
    let { signal } = controls;
    if (tokenBudget !== undefined && usage(0, tokenBudget) === undefined) throw new TypeError('Invalid token budget');
    const Turn = loadTurn();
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
            input = await lookup({ context, actionId: cmd.actionId });
            continue;
          }
          if ('claim' in cmd) {
            // Settle the durable claim even if the client disconnected while saving it.
            input = { saved: true, now: Date.now(), cancelled: signal?.aborted };
            signal = undefined;
            continue;
          }
          if ('empty' in cmd) return { finishReason: 'completed', text: null };
          if ('interrupt' in cmd)
            return { finishReason: 'interrupted', text: null, interrupt: cmd.interrupt, actionId: cmd.actionId };
          if ('preview' in cmd) {
            prepared = await action(cmd.preview.name, context).prepare(cmd.preview.args, context);
            input = { terms: prepared.terms, now: Date.now() };
            continue;
          }
          if ('execute' in cmd) {
            if (!prepared) throw new Error('Missing preview');
            input = await prepared.commit({
              context,
              revision: cmd.revision,
              actionId: cmd.actionId,
            });
            continue;
          }
          if ('complete' in cmd) {
            if (cmd.status)
              return {
                finishReason: 'completed',
                text: cmd.complete,
                actionStatus: cmd.status,
                actionId: cmd.actionId,
              };
            return { finishReason: 'completed', text: cmd.complete, ...(output !== undefined && { output }) };
          }
          if ('stop' in cmd) return { finishReason: cmd.stop, text: null };
          if ('read' in cmd) {
            onProgress?.('read');
            signal?.throwIfAborted();
            const { tool } = catalog.get(cmd.read.name)!;
            if (!('invoke' in tool)) throw new Error('Expected a read');
            input = { result: await tool.invoke(cmd.read.args, context) };
            continue;
          }
          if (cmd.history.some(row => 'call' in row && !catalog.get(row.call.name)?.tool.allowed(context)))
            throw new Error('Access denied');
          if ('review' in cmd && 'name' in cmd.proposal && !catalog.get(cmd.proposal.name)?.tool.allowed(context))
            throw new Error('Access denied');
          const visible = 'generate' in cmd ? new Map(visibleTools(context)) : catalog;
          if (!prepare) throw new Error('Unexpected inference');
          const request = prepare(cmd, question, visible, {
            images,
            output: controls.output,
          });
          if (!request) return { finishReason: 'error', text: null };
          signal?.throwIfAborted();
          if (!Turn.allows(questionBytes, request.bytes, total, tokenBudget))
            return { finishReason: 'limit', text: null };
          onProgress?.('generate' in cmd ? 'generate' : 'review');
          signal?.throwIfAborted();
          const { response, tokens } = await request.send(signal);
          total = usage(total, tokens);
          if (response === undefined || (controls.output && 'generate' in cmd && !response))
            return { finishReason: 'error', text: null };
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

  async function dispatch(
    row: ReturnType<typeof conversation>,
    operation: Operation,
    context: C,
    controls: Initial = {},
  ) {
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
        actions: Object.fromEntries(tools.filter(n => actions.has(n)).map(n => [n, actions.get(n)![handlers].inChat])),
        now: Date.now(),
        nextId: crypto.randomUUID(),
      };
      const result = await drive(question, context, controls, { open, save });
      return row.saved ? { ...result, threadId: row.id } : result;
    });
  }

  function thread({ id }: { id?: string } = {}) {
    const row = conversation(storage, id);
    return {
      id: row.id,
      run: <O extends z.ZodObject = z.ZodObject>(question: string, ...[options]: RunAccess<C, Controls<O>>) =>
        options && 'prior' in options
          ? Promise.resolve<Result<z.output<O>>>({ finishReason: 'thread_conflict', text: null })
          : (dispatch(row, { op: 'run', question }, options?.context as C, options) as Promise<Result<z.output<O>>>),
      resume: (decision: Decision, ...[options]: RunAccess<C, Cancellation>) =>
        dispatch(row, resumeOperation(decision), options?.context as C, { signal: options?.signal }),
      restore: (...[options]: Access<C>) => dispatch(row, { op: 'restore' }, options?.context as C),
    };
  }
  return {
    hasActions: actions.size > 0,
    direct: ({ name, args }: { name: string; args: unknown }, ...[options]: RunAccess<C, Cancellation>) =>
      dispatch(
        conversation(storage),
        { op: 'propose', proposal: { name, args: structuredClone(args) } },
        options?.context as C,
        { signal: options?.signal },
      ),
    thread,
    handle(request: Request, ...[options]: RunAccess<C, HttpControls>) {
      const context = options?.context as C;
      return serve(request, async (input, signal, onProgress) => {
        if (options && 'prior' in options) return { finishReason: 'thread_conflict', text: null };
        if (!actions.size && !('question' in input)) return { finishReason: 'thread_conflict', text: null };
        if (input.threadId && !storage) return { finishReason: 'thread_conflict', text: null };
        if ('question' in input) {
          const { instructions, ephemeral, tokenBudget } = options ?? {};
          const controls = { instructions, ephemeral, tokenBudget, signal, onProgress };
          if (!storage) return drive(input.question, context, controls);
          const row = conversation(storage, input.threadId);
          return dispatch(row, { op: 'run', question: input.question }, context, controls);
        }
        const operation: Operation = 'restore' in input ? { op: 'restore' } : resumeOperation(input);
        return dispatch(conversation(storage, input.threadId), operation, context, { signal });
      });
    },
    run: <O extends z.ZodObject = z.ZodObject>(question: string, ...[options]: RunAccess<C, Initial<O>>) =>
      (actions.size
        ? dispatch(conversation(storage), { op: 'run', question }, options?.context as C, options)
        : drive(question, options?.context as C, options)) as Promise<Result<z.output<O>>>,
  };
}
