import {
  validationIssue,
  modelNumber,
  CheckedInput,
  unchanged,
  validate,
  check,
  finiteNumber,
  answerSchema,
} from './schema.js';
import { loadTurn } from '#turn';
import { emit, finish, observe } from './log.js';
import { usage, record } from './usage.js';
import { connect, parseModelJson } from './provider.js';

import { accessKeys, checkOptions, decisionInput, previewOption, stepLimit } from './options.js';
import { handlers } from './handlers.js';
import { indexTools } from './catalog.js';
import { registerPlugins } from './plugins.js';
import { conversation } from './thread.js';
import { streamTurn } from './stream.js';
import type {
  RunAccess,
  PluginChanges,
  ObjectSchema,
  Store,
  DecisionInput,
  Action,
  Result,
  TurnResult,
  Usage,
  Stop,
  Attachment,
  Catalog,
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

// Only receipt fields can affect the outcome. Project after JSON serialization hooks.
function receiptFields(key: string, value: unknown) {
  if (key !== 'result') return value;
  const fields: Record<string, string> = {};
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    for (const name of ['status', 'text']) {
      if (!Object.prototype.propertyIsEnumerable.call(value, name)) continue;
      const field = Reflect.get(value, name);
      // A lone surrogate cannot cross the UTF-8 boundary. Keep the write outcome.
      if (typeof field === 'string' && !/\p{Surrogate}/u.test(field)) fields[name] = field;
    }
  }
  return fields;
}

// Blobs are immutable. Bind caller-owned bytes and metadata before storage can yield.
function snapshotFile(file: Attachment | Blob) {
  if (!file || typeof file !== 'object' || !('data' in file)) return file;
  const { data, mediaType, filename } = file;
  return { mediaType, data: data instanceof Uint8Array ? new Uint8Array(data) : data, filename };
}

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
    return { mediaType, data: file.data, filename };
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
function questionControls(options?: HttpControls): HttpControls {
  const { storage, instructions, ephemeral, timeZone, tokenBudget, approvalTimeoutMs } = options ?? {};
  return {
    storage,
    instructions,
    // Keep the original key for toJSON filters. Even a redacted screen excludes lookup history.
    ephemeral: ephemeral && (JSON.parse(JSON.stringify({ ephemeral })).ephemeral ?? {}),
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

let lastClockFormat: { timeZone: string; format: Intl.DateTimeFormat } | undefined;

function clockFormat(timeZone: string) {
  if (lastClockFormat && lastClockFormat.timeZone === timeZone) return lastClockFormat.format;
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
  lastClockFormat = { timeZone, format };
  return format;
}

function localClock(timeZone: string) {
  const format = clockFormat(timeZone);
  const parts = Object.fromEntries(format.formatToParts(Date.now()).map(({ type, value }) => [type, value]));
  const { year, month, day, hour, minute, second, weekday, timeZoneName } = parts;
  const offset = timeZoneName.slice(3) || '+00:00';
  return { zone: timeZone, weekday, local: `${year}-${month}-${day}T${hour}:${minute}:${second}${offset}` };
}

export function runtime<C extends object>({
  model,
  router,
  plugins,
  limits,
  tools = {},
  version,
  logger,
  timeZone: defaultZone,
}: Partial<AgentOptions<C>>) {
  const maxSteps = stepLimit(limits);
  const connection = model && connect(model, router);
  const { catalog, actions } = indexTools(tools);
  const bindPlugins = registerPlugins(plugins);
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
          onReset: reset,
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
    const outputSchema = answer ? answerSchema(answer) : undefined;
    const Turn = loadTurn();
    signal?.throwIfAborted();
    const files = controls.files ? await Promise.all(controls.files.map(attachment)) : [];
    let output: unknown;
    const questionBytes = new TextEncoder().encode(question).length;
    // Saved turns require the opening tool set. Stateless turns require only disclosed tools.
    const requiredTools = new Set(session?.open.tools);
    function hasAccess(visible?: Catalog) {
      for (const [name, entry] of catalog) {
        const allowed = visible ? visible.has(name) : entry.tool[handlers].allowed(context);
        const required = requiredTools.has(name);
        if (session ? allowed !== required : required && !allowed) return false;
      }
      return true;
    }

    function checkAccess(visible?: Catalog) {
      if (!hasAccess(visible)) throw new Error('Access denied');
    }

    const turn = new Turn();
    const hooks = asking ? bindPlugins?.(turn, question, checkAccess, signal) : undefined;

    async function loop(): Promise<TurnResult> {
      let direct = false;
      let checked: CheckedInput[] = [];
      let outputs: ReadonlyMap<string, string> | undefined;
      let prepared: Awaited<ReturnType<Action<C>[typeof handlers]['prepare']>> | undefined;
      const { instructions, ephemeral } = controls;
      const open = session?.open ?? null;
      let input: unknown = open;
      const guided = instructions !== undefined || ephemeral !== undefined || clock !== undefined;
      if (asking && (connection?.tiered || maxSteps !== undefined || guided || files.length || answer))
        input = {
          open,
          tiered: connection?.tiered,
          maxSteps,
          hasFiles: files.length > 0,
          structured: !!answer,
          guidance: { instructions, ephemeral, clock },
        };
      try {
        steps: for (;;) {
          signal?.throwIfAborted();
          checkAccess();
          const toolData =
            input && typeof input === 'object' && ('terms' in input || 'proposal' in input || 'readOK' in input);
          const outcome = input && typeof input === 'object' && 'status' in input;
          let cmd: Command = JSON.parse(
            turn.step(JSON.stringify(input, toolData ? finiteNumber : outcome ? receiptFields : undefined)),
          );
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
            // Skip host callbacks on cancellation. The access check can itself abort the request.
            const allowed = !signal?.aborted && hasAccess();
            const cancelled = !allowed || !!signal?.aborted;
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
                handler.prepare(checked[0] ?? call.args, context, signal),
              );
              input = { terms: prepared.terms, now: Date.now() };
            } else {
              prepared = await handler.prepare(checked[0] ?? call.args, context, signal, false);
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
            if (!asking && answer) {
              // Validate the saved value without applying a transformation twice.
              try {
                const raw = parseModelJson(cmd.complete, loadTurn().valid_app_json);
                // Snapshot the JSON value before validation so both sides serialize -0 as 0.
                const saved = JSON.parse(JSON.stringify(raw));
                output = await validate(answer, raw);
                if (!unchanged(saved, JSON.parse(JSON.stringify(output, modelNumber))))
                  return { stop: 'thread_conflict' };
              } catch {
                return { stop: 'thread_conflict' };
              }
              checkAccess();
            }
            if (!answer && asking && (direct || hooks?.review)) streamObserver?.onText?.(cmd.complete);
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
            const { name, args } = cmd.read;
            const proposed = checked[cmd.callIndex ?? 0];
            const readOK = unchanged(args, proposed.value);
            const result = await handler.invoke(proposed, context, name, logger, signal);
            hooks?.recordRead(name);
            input = { result, readOK, outputSchema: outputs?.get(name) };
            continue;
          }
          // A new generation supersedes the draft the turn declined.
          reset();
          if (!connection) throw new Error('Unexpected inference');
          const { compress, classify, tier } = cmd;
          let visible = new Map(compress || classify ? [] : visibleTools(context));
          if (!compress && !classify) checkAccess(visible);
          const answerReads = cmd.answerOnly ? visible : undefined;
          if (cmd.answerOnly) visible = new Map();
          else if (!session) for (const name of visible.keys()) requiredTools.add(name);
          let request =
            compress || classify
              ? connection.prepare(cmd, compress ?? question, visible, { files: [] })
              : connection.prepare(cmd, question, visible, {
                  files,
                  output: outputSchema,
                });
          signal?.throwIfAborted();
          const checkSize = (size: number) =>
            Turn.limit_reason(questionBytes, size, totals.totalTokens, tokenBudget) as Stop['limitReason'];
          const ordinary = !compress && !classify ? hooks : undefined;
          if (ordinary) {
            const reason = checkSize(0);
            if (reason) return { stop: 'limit', limitReason: reason };
          }
          const attempt = ordinary?.request(cmd, answerReads ?? visible, request);
          let selection: PluginChanges | undefined;
          if (attempt) {
            const pending = attempt.beforeGenerate();
            selection = attempt.finalize(pending instanceof Promise ? await pending : pending);
            // Rejecting a shortcut leaves this request and its tool selection intact.
            if (selection?.answer && hooks?.review) {
              const review = attempt.response({ text: selection.answer });
              const decision = review instanceof Promise ? await review : review;
              if (decision?.retry) delete selection.answer;
            }
            if (selection && !selection.answer) request.select(selection);
          }

          let response;
          direct = !!selection?.answer;
          if (selection?.answer) {
            checkAccess();
            signal?.throwIfAborted();
            response = { text: selection.answer, calls: undefined };
          } else {
            let limitReason = checkSize(request.bytes);
            let compact = false;
            while (limitReason === 'request_size') {
              const omit = Turn.request_omission(
                questionBytes,
                cmd.history.some(entry => Object.hasOwn(entry, 'previousReads')),
                request.outputs.size > 0,
                !compact && !!cmd.hintedGenerate,
              );
              if (omit === 'previousReads') {
                for (const entry of cmd.history) if ('user' in entry) delete entry.previousReads;
              } else if (omit === 'outputSchema' || omit === 'hintedGenerate') compact = true;
              else break;
              request = connection.prepare(cmd, question, visible, { files, output: outputSchema, compact });
              if (selection) request.select(selection);
              limitReason = checkSize(request.bytes);
            }
            if (compress && limitReason) {
              input = { skipped: limitReason };
              continue;
            }
            if (limitReason) return { stop: 'limit', limitReason };
            if (attempt) {
              attempt.bind(request);
              if (selection) request.apply(selection, bytes => !checkSize(bytes));
            }
            if (!classify) progress(compress ? 'compress' : 'generate');
            checkAccess();
            signal?.throwIfAborted();
            const start = logger ? performance.now() : 0;
            let reply, tokens;
            try {
              reply = await request.send(
                signal,
                hooks?.review && streamObserver ? { ...streamObserver, onText() {} } : streamObserver,
              );
              if (reply.response instanceof Error) throw reply.response;
              response = reply.response;
            } catch (error) {
              signal?.throwIfAborted();
              if (streamObserver && !compress && !classify) checkAccess();
              if (!compress) throw error;
            } finally {
              tokens = record(totals, reply?.counts);
            }
            if (logger) {
              const purpose = compress ? ('compress' as const) : classify ? ('classify' as const) : undefined;
              emit(logger, 'debug', start, {
                event: 'generate',
                ...(purpose && { purpose }),
                ...(tier && !(classify && router) && { tier }),
                ...(tokens !== undefined && { tokens }),
              });
            }
            signal?.throwIfAborted();
            if (tokenBudget !== undefined && reply?.counts?.invalid) {
              reset();
              return { stop: 'limit', limitReason: 'token_budget' };
            }
            if (compress || classify) {
              input = reply ? (response ?? { invalid: true }) : null;
              continue;
            }
          }
          outputs = request.outputs;
          checked = [];
          for (const call of response?.calls ?? []) {
            const schema = visible.get(call.name)!.inputSchema;
            let parsed = await check(schema, structuredClone(call.args));
            if (parsed.issues) {
              const issue = validationIssue(parsed.issues[0]);
              const pending = hooks?.invalid(call, issue.path);
              const repair = pending instanceof Promise ? await pending : pending;
              if (repair?.args && visible.get(call.name)!.read) {
                const corrected = await check(schema, structuredClone(repair.args));
                if (!corrected.issues && unchanged(repair.args, corrected.value)) {
                  parsed = corrected;
                  call.args = repair.args;
                }
              }
              if (parsed.issues) {
                input = {
                  invalidCall: {
                    name: call.name,
                    args: call.args,
                    schema: request.inputSchema(call.name),
                    ...issue,
                  },
                  ...(repair?.feedback && { pluginFeedback: repair.feedback }),
                };
                continue steps;
              }
            }
            checked.push(new CheckedInput(schema, parsed.value));
          }
          if (response === undefined) {
            reset();
            return { stop: 'error' };
          }
          if (!direct && attempt && response && (response.calls || typeof response.text === 'string')) {
            // A review must see the whole validated batch, including a repaired call.
            if (hooks?.review) {
              if (response.calls?.some(({ args }) => !args || typeof args !== 'object' || Array.isArray(args)))
                return { stop: 'error' };
              const draft = response.calls ? JSON.stringify(response.calls) : response.text;
              if (new TextEncoder().encode(draft).length > Turn.text_limit())
                return { stop: 'limit', limitReason: 'request_size' };
            }
            const pending = attempt.response(response);
            const decision = pending instanceof Promise ? await pending : pending;
            if (decision?.retry) {
              reset();
              input = { pluginRetry: decision.retry.feedback };
              continue;
            }
          }
          if (answer && typeof response?.text === 'string') {
            let raw: unknown;
            try {
              raw = parseModelJson(response.text);
            } catch {
              input = { invalidOutput: true };
              continue;
            }
            try {
              const parsed = await check(answer, raw);
              if (parsed.issues) {
                input = /\p{Surrogate}/u.test(response.text)
                  ? { invalidOutput: true }
                  : {
                      invalidOutput: true,
                      raw: response.text,
                      schema: outputSchema,
                      issues: parsed.issues.slice(0, 3).map(validationIssue),
                    };
                continue;
              }
              output = parsed.value;
              response.text = JSON.stringify(output, modelNumber);
            } catch {
              return { stop: 'error' };
            }
          }
          input = response;
        }
      } finally {
        turn.free();
      }
    }
    const start = logger ? performance.now() : 0;
    const operation = session?.open.op ?? 'run';
    try {
      const result = await loop();
      if (logger) finish(logger, start, operation, result, totals.totalTokens, hooks?.reviewFailures);
      return result;
    } catch (error) {
      reset();
      emit(logger, 'error', start, {
        event: 'turn',
        operation,
        failed: true,
        totalTokens: totals.totalTokens,
        ...(hooks?.reviewFailures && { reviewFailures: hooks.reviewFailures }),
      });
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
    const readBindings = loadTurn().use_read_history(operation.op, !!controls.files?.length, !!controls.ephemeral)
      ? Object.fromEntries(tools.filter(n => !actions.has(n)).map(n => [n, catalog.get(n)!.tool.id ?? null]))
      : undefined;
    let messages;
    if (saved) {
      messages = await Promise.all(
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
            // The enclosing thread must not reduce a result's JSON nesting limit.
            return { ...text, tools: entries.map(entry => JSON.stringify(entry, finiteNumber)) };
          } catch {
            return text; // A changed schema must not prevent reopening the conversation.
          }
        }),
      );
    }
    const open = {
      readBindings,
      id: row.id,
      saved: saved && { ...saved, messages },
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
    const files = options?.files;
    const controls = {
      ...questionControls(options),
      files: Array.isArray(files) ? Array.from(files, snapshotFile) : files,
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
    async restore(threadId: string, ...[options]: RunAccess<C, Store & { output?: ObjectSchema }>) {
      checkOptions(options, [...accessKeys, 'output']);
      if (!threadId) throw new TypeError('Expected a thread ID');
      const output = options?.output;
      const turn = await dispatch(
        threadId,
        { op: 'restore', conversation: !!model, structured: !!output },
        options?.context as C,
        { storage: options?.storage, output },
      );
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
