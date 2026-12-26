import { CheckedInput, validate, check, jsonSchema } from './schema.js';
import { loadTurn } from '#turn';
import { emit, finish, observe } from './log.js';
import { usage } from './usage.js';
import { connect } from './provider.js';

import { handlers } from './handlers.js';
import { indexTools } from './catalog.js';
import { conversation } from './thread.js';
import type {
  RunAccess,
  Store,
  DecisionInput,
  Action,
  Result,
  TurnResult,
  Stop,
  Attachment,
  Operation,
  HttpControls,
  Cancellation,
  Controls,
  Command,
  AgentOptions,
  ProgressStage,
  StreamEvent,
  StreamObserver,
  StreamResult,
} from './types.js';

async function attachment(file: Attachment | Blob): Promise<Attachment> {
  const Turn = loadTurn();
  const filename = 'data' in file ? file.filename : 'name' in file ? file.name : undefined;
  if (filename !== undefined && (typeof filename !== 'string' || !Turn.valid_filename(filename)))
    throw new TypeError('Expected a filename');
  const raw = 'data' in file ? file.mediaType : file.type;
  const mediaType = typeof raw === 'string' && Turn.media_type(raw);
  if (!mediaType) throw new TypeError('Expected a file media type');
  if ('data' in file) {
    if (!(file.data instanceof Uint8Array)) throw new TypeError('Expected file bytes');
    return { mediaType, data: new Uint8Array(file.data), filename };
  }
  return { mediaType, data: new Uint8Array(await file.arrayBuffer()), filename };
}

const accessKeys = ['context', 'storage'];
const httpKeys = [...accessKeys, 'instructions', 'ephemeral', 'tokenBudget', 'preview', 'approvalTimeoutMs'];
// Shared run options may include private attachments and schemas. HTTP never forwards them.
const handleKeys = [...httpKeys, 'files', 'output'];
const runKeys = [...handleKeys, 'signal', 'threadId'];

export function checkOptions(options: object | undefined, allowed: string[]) {
  if (!options) return;
  for (const key of Reflect.ownKeys(options)) {
    if (typeof key !== 'string' || !allowed.includes(key)) throw new TypeError('Unexpected option: ' + String(key));
  }
}

export function previewOption(options?: { preview?: boolean }) {
  if (options && 'preview' in options && !Object.hasOwn(options, 'preview'))
    throw new TypeError('Inherited preview option');
  const value = options?.preview;
  if (value !== undefined && typeof value !== 'boolean') throw new TypeError('Expected boolean preview option');
  return value ?? true;
}

// Keep SDK stops distinct from exceptions thrown by host code and from HTTP responses.
/** A turn stopped by the agent. Inspect reason before deciding how to recover. */
export class AgentError extends Error {
  constructor(
    readonly reason: Stop['stop'],
    readonly limitReason?: Stop['limitReason'],
  ) {
    super(loadTurn().stop_message(reason, limitReason ?? ''));
    this.name = 'AgentError';
  }
}

function result(turn: TurnResult): Result<unknown> {
  if (!turn) throw new AgentError('error');
  if ('stop' in turn) throw new AgentError(turn.stop, turn.limitReason);
  if (turn.status === null) throw new AgentError('error');
  return turn;
}

export function runtime<C extends object>({ model, reviewer, tools = {}, version, logger }: Partial<AgentOptions<C>>) {
  const connection = model && connect(model, reviewer);
  const { catalog, actions } = indexTools(tools);
  if (actions.size && !version?.trim()) throw new TypeError('Actions need a version');

  const restoreKeys = model ? accessKeys : [...accessKeys, 'version', 'logger'];
  const decisionKeys = [...restoreKeys, 'actionId', 'action', 'signal'];

  function action(name: string, context: C) {
    const tool = actions.get(name);
    if (!tool?.[handlers].allowed(context)) throw new Error('Access denied');
    return tool[handlers];
  }

  function visibleTools(context: C, actionsOnly = false) {
    return [...catalog].filter(
      ([name, entry]) => (!actionsOnly || actions.has(name)) && entry.tool[handlers].allowed(context),
    );
  }

  function names(context: C) {
    return visibleTools(context).map(([name]) => name);
  }

  async function drive(
    question: string,
    context: C,
    controls: Controls = {},
    session?: {
      open: { tools: string[]; op: Operation['op']; approvalTimeoutMs?: number; preview?: boolean };
      save: (row: NonNullable<Command['save']>) => Promise<boolean>;
    },
    observer?: StreamObserver,
  ): Promise<TurnResult> {
    if (typeof question !== 'string') throw new TypeError('Expected a question');
    let total: number | undefined = 0;
    const { tokenBudget, output: answer, approvalTimeoutMs } = controls;
    let emitted = false;
    const progress = (stage: ProgressStage, description?: string) => {
      observer?.onProgress?.(stage, description);
    };
    const reset = () => {
      if (!emitted) return;
      emitted = false;
      observer?.onReset?.();
    };
    const toolProgress = (stage: ProgressStage, toolName?: string) => {
      const entry = toolName ? catalog.get(toolName) : undefined;
      const description = entry && entry.tool[handlers].allowed(context) ? entry.label : undefined;
      progress(stage, description);
    };
    const streamObserver: StreamObserver | undefined = observer
      ? {
          onTool: toolName => toolProgress('tool', toolName),
          onText: observer.onText
            ? delta => {
                checkAccess();
                emitted = true;
                observer.onText!(delta);
              }
            : undefined,
          onReset: () => reset(),
        }
      : undefined;
    if (session && !previewOption(controls)) session.open.preview = false;
    if (approvalTimeoutMs !== undefined) {
      if (
        !Number.isSafeInteger(approvalTimeoutMs) ||
        approvalTimeoutMs <= 0 ||
        !Number.isSafeInteger(Date.now() + approvalTimeoutMs)
      )
        throw new TypeError('Invalid approvalTimeoutMs');
      if (session) session.open.approvalTimeoutMs = approvalTimeoutMs;
    }
    let { signal } = controls;
    if (tokenBudget !== undefined && usage(0, tokenBudget) === undefined) throw new TypeError('Invalid token budget');
    const outputSchema = answer ? jsonSchema(answer, 'input') : undefined;
    if (answer && outputSchema?.type !== 'object') throw new TypeError('Expected object output');
    const Turn = loadTurn();
    if ('images' in controls) throw new TypeError('Use files instead of images');
    signal?.throwIfAborted();
    const files = controls.files ? await Promise.all(controls.files.map(attachment)) : [];
    let output: unknown;
    const questionBytes = new TextEncoder().encode(question).length;
    // Saved turns require the opening tool set. Stateless turns require only disclosed tools.
    const requiredTools = new Set(session?.open.tools);
    function checkAccess() {
      let denied = false;
      for (const [name, entry] of catalog) {
        const allowed = entry.tool[handlers].allowed(context);
        const required = requiredTools.has(name);
        if (session ? allowed !== required : required && !allowed) denied = true;
      }
      if (denied) throw new Error('Access denied');
    }

    async function loop(): Promise<TurnResult> {
      const turn = new Turn();
      let checked: CheckedInput | undefined;
      let prepared: Awaited<ReturnType<Action<C>[typeof handlers]['prepare']>> | undefined;
      const { instructions, ephemeral } = controls;
      const open = session?.open ?? null;
      let input: unknown =
        !connection?.tiered && instructions === undefined && ephemeral === undefined
          ? open
          : { open, tiered: connection?.tiered, guidance: { instructions, ephemeral } };
      try {
        for (;;) {
          signal?.throwIfAborted();
          checkAccess();
          const cmd: Command = JSON.parse(turn.step(JSON.stringify(input)));
          if (logger && (cmd.routing || cmd.compressionOutcome)) {
            const now = performance.now();
            if (cmd.routing) emit(logger, 'debug', now, { event: 'routing', ...cmd.routing });
            if (cmd.compressionOutcome)
              emit(logger, 'debug', now, { event: 'compression', compressionOutcome: cmd.compressionOutcome });
          }
          if (cmd.save && !(await session!.save(cmd.save))) {
            reset();
            return { stop: 'thread_conflict' };
          }
          if ('claim' in cmd) {
            // Settle the durable claim even if the client disconnected while saving it.
            input = { saved: true, now: Date.now(), cancelled: signal?.aborted };
            signal = undefined;
            continue;
          }
          if ('empty' in cmd) return cmd.dialogue ? { history: cmd.dialogue, status: null } : null;
          const restored = cmd.dialogue ? { history: cmd.dialogue } : {};
          if ('pending' in cmd)
            return {
              ...restored,
              status: 'pending',
              ...cmd.pending,
              actionId: cmd.actionId,
            };
          if ('preview' in cmd || 'prepare' in cmd) {
            const call = 'preview' in cmd ? cmd.preview : cmd.prepare;
            const handler = action(call.name, context);
            if ('preview' in cmd) {
              toolProgress('preview', call.name);
              prepared = await observe(logger, 'preview', call.name, () =>
                handler.prepare(checked ?? call.args, context, signal),
              );
              input = { terms: prepared.terms, now: Date.now() };
            } else {
              prepared = await handler.prepare(checked ?? call.args, context, signal, false);
              input = { prepared: true };
            }
            continue;
          }
          if ('execute' in cmd) {
            if (!prepared) throw new Error('Missing preview');
            const current = prepared;
            input = await observe(logger, 'execute', cmd.execute.name, () =>
              current.commit(
                cmd.revision === null
                  ? { context }
                  : {
                      context,
                      revision: cmd.revision,
                      actionId: cmd.actionId,
                    },
              ),
            );
            continue;
          }
          if ('complete' in cmd) {
            if (cmd.status) return { ...restored, status: cmd.status, output: cmd.complete, actionId: cmd.actionId };
            return { ...restored, status: 'completed', output: answer ? output : cmd.complete };
          }
          if ('stop' in cmd) {
            reset();
            const { stop, limitReason } = cmd;
            return stop === 'outcome_unknown' ? { ...restored, status: stop } : { stop, limitReason };
          }
          if ('read' in cmd) {
            toolProgress('read', cmd.read.name);
            signal?.throwIfAborted();
            const handler = catalog.get(cmd.read.name)!.tool[handlers];
            if (!('invoke' in handler)) throw new Error('Expected a read');
            input = { result: await handler.invoke(checked ?? cmd.read.args, context, cmd.read.name, logger, signal) };
            continue;
          }
          if (cmd.history.some(row => 'call' in row && !catalog.get(row.call.name)?.tool[handlers].allowed(context)))
            throw new Error('Access denied');
          const visible = new Map(
            'generate' in cmd && cmd.answerOnly ? [] : visibleTools(context, 'generate' in cmd && cmd.actionsOnly),
          );
          if (!session && 'generate' in cmd && !cmd.compress && !cmd.classify)
            for (const name of visible.keys()) requiredTools.add(name);
          if ('review' in cmd && 'name' in cmd.proposal && !visible.has(cmd.proposal.name))
            throw new Error('Access denied');
          if (!connection) throw new Error('Unexpected inference');
          const compress = 'generate' in cmd ? cmd.compress : undefined;
          const classify = 'generate' in cmd && cmd.classify;
          const request =
            compress || classify
              ? connection.prepare(cmd, compress ?? question, visible, { files: [] })
              : connection.prepare(cmd, question, visible, {
                  files,
                  output: outputSchema,
                });
          if (!request) return { stop: 'error' };
          signal?.throwIfAborted();
          const limitReason = Turn.limit_reason(
            questionBytes,
            request.bytes,
            total,
            tokenBudget,
          ) as Stop['limitReason'];
          if (compress && limitReason) {
            input = { skipped: limitReason };
            continue;
          }
          if (limitReason) return { stop: 'limit', limitReason };
          if (!classify) progress(compress ? 'compress' : 'generate' in cmd ? 'generate' : 'review');
          signal?.throwIfAborted();
          const start = logger ? performance.now() : 0;
          const review =
            logger && 'review' in cmd
              ? {
                  criteria: Object.keys(cmd.criteria),
                  target:
                    'name' in cmd.proposal
                      ? { event: 'tool.review' as const, tool: cmd.proposal.name }
                      : { event: 'answer.review' as const },
                }
              : undefined;
          const reply = await request.send(signal, streamObserver).catch(error => {
            if (!compress) throw error;
            signal?.throwIfAborted();
            return { response: null, tokens: undefined, unavailable: true };
          });
          if (logger) {
            const tokens = usage(0, reply.tokens);
            const counts = tokens === undefined ? {} : { tokens };
            if (review) {
              const verdict =
                typeof reply.response === 'string' && review.criteria.includes(reply.response)
                  ? reply.response
                  : 'invalid';
              emit(logger, 'debug', start, { ...review.target, verdict, ...counts });
            } else {
              const purpose = compress ? ('compress' as const) : classify ? ('classify' as const) : undefined;
              emit(logger, 'debug', start, {
                event: 'generate',
                ...(purpose && { purpose }),
                ...('generate' in cmd && cmd.tier && { tier: cmd.tier }),
                ...counts,
              });
            }
          }
          total = usage(total, reply.tokens);
          if (compress || classify) {
            input = reply.response ?? ('unavailable' in reply ? null : { invalid: true });
            continue;
          }
          let response = reply.response;
          let fields: string[] | undefined;
          if ('generate' in cmd) {
            checked = undefined;
            const call = response && typeof response === 'object' && response.calls?.[0];
            if (call) {
              const schema = visible.get(call.name)!.inputSchema;
              try {
                checked = new CheckedInput(schema, await validate(schema, structuredClone(call.args)));
                fields = checked.unchangedFields(call.args);
              } catch {
                response = null;
              }
            }
          }
          if (response === undefined || (answer && 'generate' in cmd && !response)) return { stop: 'error' };
          if (answer && response && typeof response === 'object' && typeof response.text === 'string') {
            let raw: unknown;
            try {
              raw = JSON.parse(response.text);
            } catch {
              input = { invalidOutput: true };
              continue;
            }
            try {
              const parsed = await check(answer, raw);
              if (parsed.issues) {
                input = { invalidOutput: true };
                continue;
              }
              output = parsed.value;
              response.text = JSON.stringify(output);
            } catch {
              return { stop: 'error' };
            }
          }
          input = fields && typeof response === 'object' ? { ...response, fields } : response;
        }
      } finally {
        turn.free();
      }
    }
    const start = logger ? performance.now() : 0;
    const operation = session?.open.op ?? 'run';
    try {
      const result = await loop();
      if (logger) finish(logger, start, operation, result, total);
      return result;
    } catch (error) {
      reset();
      emit(logger, 'error', start, { event: 'turn', operation, failed: true, totalTokens: total });
      throw error;
    }
  }

  async function dispatch(
    id: string | undefined,
    operation: Operation,
    context: C,
    controls: Controls = {},
    observer?: StreamObserver,
  ) {
    const question = operation.op === 'run' ? operation.question : '';
    const row = await conversation(id, controls.storage);
    const { saved, fresh, save } = row;
    const tools = names(context);
    const open = {
      id: row.id,
      saved,
      budgeted: controls.tokenBudget !== undefined,
      fresh,
      ...operation,
      tools,
      version,
      actions: Object.fromEntries(
        tools
          .filter(n => actions.has(n))
          .map(n => {
            const action = actions.get(n)!;
            return [n, { id: action.id }];
          }),
      ),
      now: Date.now(),
      nextId: crypto.randomUUID(),
    };
    const result = await drive(question, context, controls, { open, save }, observer);
    return row.persisted && result && !('stop' in result) ? { ...result, threadId: row.id } : result;
  }

  async function decide(input: DecisionInput & Cancellation & Partial<Store> & { context?: C }) {
    checkOptions(input, decisionKeys);
    const proto = Object.getPrototypeOf(input);
    const idField = Object.getOwnPropertyDescriptor(input, 'actionId');
    const actionField = Object.getOwnPropertyDescriptor(input, 'action');
    if (
      !actions.size ||
      (proto !== null && proto !== Object.prototype) ||
      !idField?.enumerable ||
      !actionField?.enumerable ||
      typeof idField.value !== 'string' ||
      typeof actionField.value !== 'string'
    )
      throw new TypeError('Expected an actionId and action decision');
    const actionId = idField.value;
    const action = actionField.value as DecisionInput['action'];
    const id = loadTurn().action_thread(actionId, action);
    if (!id) throw new TypeError('Expected a displayed action ID and approve or reject');
    return dispatch(id, { op: action, actionId }, input.context as C, {
      signal: input.signal,
      storage: input.storage,
    });
  }

  function startQuestion(
    question: string,
    options: (Controls & Partial<Store> & { threadId?: string; context?: C }) | undefined,
    observer?: StreamObserver,
    signal?: AbortSignal,
  ) {
    if (options && ('actionId' in options || 'action' in options || 'approve' in options || 'reject' in options))
      throw new TypeError('A decision cannot include a question');
    checkOptions(options, runKeys);
    const context = options?.context as C;
    if (options && 'threadId' in options && !Object.hasOwn(options, 'threadId'))
      throw new TypeError('Inherited thread ID');
    const threadId = options?.threadId;
    if (threadId !== undefined && typeof threadId !== 'string') throw new TypeError('Expected a thread ID');
    const controls: (Controls & Partial<Store>) | undefined = signal ? { ...options, signal } : options;
    if (threadId !== undefined || actions.size || options?.storage)
      return dispatch(threadId, { op: 'run', question }, context, controls, observer);
    return drive(question, context, controls, undefined, observer);
  }

  return {
    async decide(input: Parameters<typeof decide>[0]) {
      return result(await decide(input));
    },
    async propose(
      args: unknown,
      options: Cancellation & Store & { context: C; preview: boolean; approvalTimeoutMs?: number },
    ) {
      const { context, ...controls } = options;
      return dispatch(
        undefined,
        { op: 'propose', proposal: { name: actions.keys().next().value!, args: structuredClone(args) } },
        context,
        controls,
      ).then(result);
    },
    /** Read the saved chat or standalone operation without executing a tool. */
    async restore(threadId: string, ...[options]: RunAccess<C, Store>) {
      checkOptions(options, restoreKeys);
      if (!threadId) throw new TypeError('Expected a thread ID');
      const turn = await dispatch(threadId, { op: 'restore', conversation: !!model }, options?.context as C, {
        storage: options?.storage,
      });
      if (turn && 'stop' in turn) throw new AgentError(turn.stop, turn.limitReason);
      return turn;
    },
    async handle(request: Request, ...[options]: RunAccess<C, HttpControls>) {
      checkOptions(options, handleKeys);
      const context = options?.context as C;
      const selected = options?.storage;
      if (actions.size && !selected) throw new TypeError('Actions need storage');
      const { serve } = await import('./http.js');
      return serve(
        request,
        { model: !!model, storage: !!selected, actions: actions.size > 0 },
        async (input, signal, observer) => {
          const access = { storage: options?.storage, signal };
          if ('question' in input) {
            const { instructions, ephemeral, tokenBudget, approvalTimeoutMs } = options ?? {};
            const controls = {
              preview: previewOption(options),
              instructions,
              ephemeral,
              tokenBudget,
              approvalTimeoutMs,
              ...access,
            };
            if (!selected) return drive(input.question, context, controls, undefined, observer);
            return dispatch(input.threadId, { op: 'run', question: input.question }, context, controls, observer);
          }
          if ('restore' in input)
            return dispatch(input.threadId, { op: 'restore', conversation: !!model }, context, access);
          return decide({ ...input, context, ...access });
        },
      );
    },
    stream(question: string, ...[options]: RunAccess<C, Controls & { threadId?: string }>) {
      if (typeof question !== 'string') throw new TypeError('Expected a question');
      const cancel = new AbortController();
      const signal = options?.signal ? AbortSignal.any([options.signal, cancel.signal]) : cancel.signal;
      const queue: StreamEvent[] = [];
      let head = 0;
      const waiting: ((item: IteratorResult<StreamEvent>) => void)[] = [];
      let closed = false;
      const finish = () => {
        closed = true;
        for (const resolve of waiting.splice(0)) resolve({ value: undefined, done: true });
      };
      const push = (event: StreamEvent) => {
        if (closed) return;
        const resolve = waiting.shift();
        if (resolve) resolve({ value: event, done: false });
        else queue.push(event);
      };
      const observer: StreamObserver = {
        onProgress: (stage, description) =>
          push(description ? { type: 'progress', stage, description } : { type: 'progress', stage }),
        onText: text => push({ type: 'text', text }),
        onReset: () => push({ type: 'reset' }),
      };
      const turn = startQuestion(question, options, observer, signal);
      const settled = turn.finally(finish).then(result);
      // Avoid an unhandled rejection if the caller consumes the stream before awaiting result.
      settled.catch(() => {});
      const close = async () => {
        finish();
        cancel.abort();
        await turn.catch(() => undefined);
      };
      const iterable: AsyncIterable<StreamEvent> = {
        [Symbol.asyncIterator]() {
          return {
            async next() {
              if (queue.length) {
                const value = queue[head++];
                // Compact in batches so a slow reader drains a burst in linear time.
                if (head * 2 >= queue.length) {
                  queue.splice(0, head);
                  head = 0;
                }
                return { value, done: false };
              }
              if (closed) return { value: undefined, done: true };
              return new Promise<IteratorResult<StreamEvent>>(resolve => waiting.push(resolve));
            },
            async return() {
              await close();
              return { value: undefined, done: true };
            },
          };
        },
      };
      return { stream: iterable, result: settled, close } as StreamResult<unknown>;
    },
    async run(
      input: string | (DecisionInput & Store & { context?: C }),
      ...[options]: RunAccess<C, Controls & { threadId?: string }>
    ) {
      if (typeof input !== 'string') {
        if (arguments.length !== 1 || !input || typeof input !== 'object')
          throw new TypeError('Expected decision options only');
        return result(await decide(input));
      }
      return startQuestion(input, options).then(result);
    },
  };
}
