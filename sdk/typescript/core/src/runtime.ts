import { CheckedInput, unchanged, validate, check, finiteNumber, jsonSchema } from './schema.js';
import { loadTurn } from '#turn';
import { emit, finish, observe } from './log.js';
import { usage, record } from './usage.js';
import { connect } from './provider.js';

import { accessKeys, checkOptions, decisionInput, previewOption, stepLimit } from './options.js';
import { handlers } from './handlers.js';
import { indexTools } from './catalog.js';
import { conversation } from './thread.js';
import { streamTurn } from './stream.js';
import type {
  RunAccess,
  Store,
  DecisionInput,
  Action,
  Result,
  TurnResult,
  Usage,
  Stop,
  Attachment,
  Operation,
  HttpControls,
  Cancellation,
  Controls,
  QuestionControls,
  Command,
  AgentOptions,
  ProgressStage,
  StreamObserver,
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

const httpKeys = [
  ...accessKeys,
  'instructions',
  'ephemeral',
  'timeZone',
  'tokenBudget',
  'preview',
  'approvalTimeoutMs',
];
// Shared run options may include private attachments and schemas. HTTP never forwards them.
const handleKeys = [...httpKeys, 'files', 'output'];
const runKeys = [...handleKeys, 'signal', 'threadId', 'newThreadId'];

// Bind request controls before any asynchronous work. Context permissions remain live.
function questionControls(options?: HttpControls) {
  const { storage, instructions, ephemeral, timeZone, tokenBudget, approvalTimeoutMs } = options ?? {};
  return {
    storage,
    instructions,
    ephemeral,
    timeZone,
    tokenBudget,
    approvalTimeoutMs,
    preview: previewOption(options),
  };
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

function result(turn: TurnResult): Result<unknown> & { usage: Usage } {
  if (!turn) throw new AgentError('error');
  if ('stop' in turn) throw new AgentError(turn.stop, turn.limitReason);
  if (turn.status === null) throw new AgentError('error');
  return turn;
}

function localClock(timeZone: string) {
  if (typeof timeZone !== 'string') throw new RangeError('Invalid timeZone');
  const format = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    timeZoneName: 'longOffset',
    weekday: 'long',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  // Intl normalizes numeric offsets, including a Unicode minus sign.
  if (/^[+-]/.test(format.resolvedOptions().timeZone)) throw new RangeError('Invalid timeZone');
  const parts = Object.fromEntries(format.formatToParts(Date.now()).map(({ type, value }) => [type, value]));
  const { year, month, day, hour, minute, second, weekday, timeZoneName } = parts;
  const offset = timeZoneName.slice(3) || '+00:00';
  return { zone: timeZone, weekday, local: `${year}-${month}-${day}T${hour}:${minute}:${second}${offset}` };
}

export function runtime<C extends object>({
  model,
  reviewer,
  limits,
  tools = {},
  version,
  logger,
  timeZone: defaultZone,
}: Partial<AgentOptions<C>>) {
  const maxSteps = stepLimit(limits);
  const connection = model && connect(model, reviewer);
  const { catalog, actions } = indexTools(tools);
  if (actions.size && !version?.trim()) throw new TypeError('Actions need a version');

  function action(name: string, context: C) {
    const tool = actions.get(name);
    if (!tool?.[handlers].allowed(context)) throw new Error('Access denied');
    return tool[handlers];
  }

  function visibleTools(context: C) {
    return [...catalog].filter(([, entry]) => entry.tool[handlers].allowed(context));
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
    const totals: Usage = { requests: 0, inputTokens: 0, outputTokens: 0, totalTokens: 0 };
    const { tokenBudget, output: answer, approvalTimeoutMs, timeZone = defaultZone } = controls;
    const asking = !session || session.open.op === 'run';
    const clock = asking && timeZone !== undefined ? localClock(timeZone) : undefined;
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
    if (session && controls.preview === false) session.open.preview = false;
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
    signal?.throwIfAborted();
    const files = controls.files ? await Promise.all(controls.files.map(attachment)) : [];
    let output: unknown;
    const questionBytes = new TextEncoder().encode(question).length;
    // Saved turns require the opening tool set. Stateless turns require only disclosed tools.
    const requiredTools = new Set(session?.open.tools);
    function hasAccess() {
      for (const [name, entry] of catalog) {
        const allowed = entry.tool[handlers].allowed(context);
        const required = requiredTools.has(name);
        if (session ? allowed !== required : required && !allowed) return false;
      }
      return true;
    }

    function checkAccess() {
      if (!hasAccess()) throw new Error('Access denied');
    }

    async function loop(): Promise<TurnResult> {
      const turn = new Turn();
      let checked: CheckedInput | undefined;
      let prepared: Awaited<ReturnType<Action<C>[typeof handlers]['prepare']>> | undefined;
      const { instructions, ephemeral } = controls;
      const open = session?.open ?? null;
      let input: unknown = open;
      const guided = instructions !== undefined || ephemeral !== undefined || clock !== undefined;
      if (asking && (reviewer === false || connection?.tiered || maxSteps !== undefined || guided))
        input = {
          open,
          tiered: connection?.tiered,
          reviewEnabled: reviewer !== false,
          maxSteps,
          guidance: { instructions, ephemeral, clock },
        };
      try {
        for (;;) {
          signal?.throwIfAborted();
          checkAccess();
          const proposal = input && typeof input === 'object' && ('terms' in input || 'proposal' in input);
          let cmd: Command = JSON.parse(turn.step(JSON.stringify(input, proposal ? finiteNumber : undefined)));
          if (logger && (cmd.routing || cmd.compressionOutcome)) {
            const now = performance.now();
            if (cmd.routing) emit(logger, 'debug', now, { event: 'routing', ...cmd.routing });
            if (cmd.compressionOutcome)
              emit(logger, 'debug', now, { event: 'compression', compressionOutcome: cmd.compressionOutcome });
          }
          while ('claim' in cmd || cmd.save) {
            if (!(await session!.save(cmd.save!))) {
              reset();
              return { stop: 'thread_conflict' };
            }
            if (!('claim' in cmd)) {
              checkAccess();
              break;
            }
            // A committed claim must settle even if access changed while saving.
            const cancelled = signal?.aborted || !hasAccess();
            signal = undefined;
            cmd = JSON.parse(turn.step(JSON.stringify({ saved: true, now: Date.now(), cancelled })));
          }
          if ('empty' in cmd) return cmd.dialogue ? { usage: totals, history: cmd.dialogue, status: null } : null;
          const restored = { usage: totals, ...(cmd.dialogue && { history: cmd.dialogue }) };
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
                  ? { context, actionId: cmd.actionId }
                  : { context, revision: cmd.revision, actionId: cmd.actionId },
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
            if (cmd.stop === 'outcome_unknown') return { ...restored, status: cmd.stop, actionId: cmd.actionId };
            return { stop: cmd.stop, limitReason: cmd.limitReason };
          }
          if ('read' in cmd) {
            toolProgress('read', cmd.read.name);
            signal?.throwIfAborted();
            const handler = catalog.get(cmd.read.name)!.tool[handlers];
            if (!('invoke' in handler)) throw new Error('Expected a read');
            const readOK = checked !== undefined && unchanged(cmd.read.args, checked.value);
            const result = await handler.invoke(checked ?? cmd.read.args, context, cmd.read.name, logger, signal);
            input = { result, readOK };
            continue;
          }
          if (!connection) throw new Error('Unexpected inference');
          const compress = 'generate' in cmd ? cmd.compress : undefined;
          const classify = 'generate' in cmd && cmd.classify;
          const visible = new Map(compress || classify ? [] : visibleTools(context));
          if (cmd.history.some(row => 'call' in row && !visible.has(row.call.name))) throw new Error('Access denied');
          if ('generate' in cmd) {
            if (cmd.answerOnly) visible.clear();
            else if (!session) for (const name of visible.keys()) requiredTools.add(name);
          } else if ('name' in cmd.proposal && !visible.has(cmd.proposal.name)) throw new Error('Access denied');
          let request =
            compress || classify
              ? connection.prepare(cmd, compress ?? question, visible, { files: [] })
              : connection.prepare(cmd, question, visible, {
                  files,
                  output: outputSchema,
                });
          if (!request) return { stop: 'error' };
          signal?.throwIfAborted();
          const checkSize = (size: number) =>
            Turn.limit_reason(questionBytes, size, totals.totalTokens, tokenBudget) as Stop['limitReason'];
          let limitReason = checkSize(request.bytes);
          if (limitReason === 'request_size' && cmd.history.some(entry => 'previousReads' in entry)) {
            for (const entry of cmd.history) if ('user' in entry) delete entry.previousReads;
            request = connection.prepare(cmd, question, visible, { files, output: outputSchema });
            if (!request) return { stop: 'error' };
            limitReason = checkSize(request.bytes);
          }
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
          let reply, tokens;
          try {
            reply = await request.send(signal, streamObserver);
          } catch (error) {
            if (!compress) throw error;
            signal?.throwIfAborted();
          } finally {
            tokens = record(totals, reply?.counts);
          }
          if (logger) {
            const counts = tokens === undefined ? {} : { tokens };
            if (review) {
              const verdict =
                typeof reply?.response === 'string' && review.criteria.includes(reply.response)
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
          if (compress || classify) {
            input = reply ? (reply.response ?? { invalid: true }) : null;
            continue;
          }
          let response = reply?.response;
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
              raw = JSON.parse(response.text, finiteNumber);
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
      if (logger) finish(logger, start, operation, result, totals.totalTokens);
      return result;
    } catch (error) {
      reset();
      emit(logger, 'error', start, { event: 'turn', operation, failed: true, totalTokens: totals.totalTokens });
      throw error;
    }
  }

  async function dispatch(
    id: string | undefined,
    operation: Operation,
    context: C,
    controls: Controls = {},
    observer?: StreamObserver,
    newThreadId?: string,
  ) {
    const question = operation.op === 'run' ? operation.question : '';
    const row = await conversation(id, controls.storage, newThreadId);
    const { saved, fresh, save } = row;
    const tools = names(context);
    const readBindings =
      operation.op === 'run' && !controls.files?.length && !controls.ephemeral
        ? Object.fromEntries(tools.filter(n => !actions.has(n)).map(n => [n, catalog.get(n)!.tool.id ?? null]))
        : undefined;
    if (saved) {
      saved.messages = await Promise.all(
        saved.messages.map(async message => {
          if (!('tools' in message)) return message;
          const { tools: entries, ...text } = message;
          if (!readBindings || !Array.isArray(entries)) return text;
          try {
            for (const entry of entries) {
              if (!Object.hasOwn(readBindings, entry.name) || readBindings[entry.name] !== (entry.toolId ?? null))
                return text;
              const { inputSchema, outputSchema } = catalog.get(entry.name)!.tool;
              if (
                !unchanged(entry.input, await validate(inputSchema, structuredClone(entry.input))) ||
                !unchanged(entry.output, await validate(outputSchema, structuredClone(entry.output)))
              )
                return text;
            }
            return message;
          } catch {
            return text; // A changed schema must not prevent reopening the conversation.
          }
        }),
      );
    }
    const open = {
      readBindings,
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
    if (!actions.size) throw new TypeError('Expected an actionId and action decision');
    const { actionId, action } = input;
    const id = loadTurn().action_thread(actionId, action);
    if (!id) throw new TypeError('Expected a displayed action ID and approve or reject');
    return dispatch(id, { op: action, actionId }, input.context as C, {
      signal: input.signal,
      storage: input.storage,
    });
  }

  function startQuestion(
    question: string,
    options: (QuestionControls & { context?: C }) | undefined,
    observer?: StreamObserver,
    signal?: AbortSignal,
  ) {
    if (options && ('actionId' in options || 'action' in options || 'approve' in options || 'reject' in options))
      throw new TypeError('A decision cannot include a question');
    if (options && 'images' in options) throw new TypeError('Use files instead of images');
    checkOptions(options, runKeys);
    const context = options?.context as C;
    if (options) {
      for (const key of ['threadId', 'newThreadId'])
        if (key in options && !Object.hasOwn(options, key)) throw new TypeError('Inherited thread ID');
    }
    const threadId = options?.threadId;
    const newThreadId = options?.newThreadId;
    if (newThreadId !== undefined) {
      if (threadId !== undefined) throw new TypeError('Choose either threadId or newThreadId');
      if (typeof newThreadId !== 'string' || !loadTurn().valid_thread_id(newThreadId))
        throw new TypeError('Expected a new thread UUID');
    }
    if (threadId !== undefined && typeof threadId !== 'string') throw new TypeError('Expected a thread ID');
    const controls = {
      ...questionControls(options),
      files: options?.files,
      output: options?.output,
      signal: signal ?? options?.signal,
    };
    if (threadId !== undefined || newThreadId !== undefined || actions.size || controls.storage)
      return dispatch(threadId, { op: 'run', question }, context, controls, observer, newThreadId);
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
        { op: 'propose', proposal: { name: actions.keys().next().value!, args } },
        context,
        controls,
      ).then(result);
    },
    /** Read the saved chat or standalone operation without executing a tool. */
    async restore(threadId: string, ...[options]: RunAccess<C, Store>) {
      checkOptions(options, accessKeys);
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
      const captured = questionControls(options);
      const selected = captured.storage;
      if (actions.size && !selected) throw new TypeError('Actions need storage');
      const { serve } = await import('./http.js');
      return serve(
        request,
        { model: !!model, storage: !!selected, actions: actions.size > 0 },
        async (input, signal, observer) => {
          const access = { storage: selected, signal };
          if ('question' in input) {
            const controls = { ...captured, signal };
            if (!selected) return drive(input.question, context, controls, undefined, observer);
            return dispatch(
              input.threadId,
              { op: 'run', question: input.question },
              context,
              controls,
              observer,
              input.newThreadId,
            );
          }
          if ('restore' in input)
            return dispatch(input.threadId, { op: 'restore', conversation: !!model }, context, access);
          return decide(decisionInput({ ...input, context, ...access }, accessKeys));
        },
      );
    },
    stream(question: string, ...[options]: RunAccess<C, QuestionControls>) {
      if (typeof question !== 'string') throw new TypeError('Expected a question');
      return streamTurn(options?.signal, (observer, signal) =>
        startQuestion(question, options, observer, signal).then(result),
      );
    },
    async run(input: string | (DecisionInput & Store & { context?: C }), ...[options]: RunAccess<C, QuestionControls>) {
      if (typeof input !== 'string') {
        if (arguments.length !== 1 || !input || typeof input !== 'object')
          throw new TypeError('Expected decision options only');
        return result(await decide(decisionInput(input, accessKeys)));
      }
      return startQuestion(input, options).then(result);
    },
  };
}
