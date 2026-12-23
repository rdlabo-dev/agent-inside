import type { ObjectSchema, Output } from './types.js';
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
  Question,
  DecisionInput,
  Action,
  Result,
  Attachment,
  Decision,
  Operation,
  HttpControls,
  Cancellation,
  ProposalControls,
  Controls,
  Initial,
  Command,
  AgentOptions,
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

function resumeOperation({ actionId, approved }: Decision): Operation {
  return { op: 'resume', decision: { actionId, approved } };
}

export function runtime<C extends object>({
  model,
  reviewer,
  tools = {},
  storage,
  version,
  logger,
}: Partial<AgentOptions<C>>) {
  const prepare = model && connect(model, reviewer);
  const { catalog, actions } = indexTools(tools, model === undefined);
  if (actions.size && !version?.trim()) throw new TypeError('Actions need a version');

  function store(options: Store = {}) {
    if (storage && options.storage) throw new TypeError('Supply storage only once');
    const selected = options.storage ?? storage;
    if (actions.size && !selected) throw new TypeError('Actions need storage');
    return selected;
  }

  function action(name: string, context: C) {
    const tool = actions.get(name);
    if (!tool?.allowed(context)) throw new Error('Access denied');
    return tool[handlers];
  }

  function visibleTools(context: C, actionsOnly = false) {
    return [...catalog].filter(([name, entry]) => (!actionsOnly || actions.has(name)) && entry.tool.allowed(context));
  }

  function names(context: C) {
    return visibleTools(context).map(([name]) => name);
  }

  async function drive(
    question: string,
    context: C,
    controls: Initial = {},
    session?: {
      open: { tools: string[]; op: Operation['op']; approvalTimeoutMs?: number };
      save: (row: unknown) => Promise<void>;
    },
  ): Promise<Result> {
    if (typeof question !== 'string') throw new TypeError('Expected a question');
    let total: number | undefined = 0;
    const { tokenBudget, onProgress, output: answer, approvalTimeoutMs } = controls;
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
    async function loop(): Promise<Result> {
      const turn = new Turn();
      let checked: CheckedInput | undefined;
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
          if ('claim' in cmd) {
            // Settle the durable claim even if the client disconnected while saving it.
            input = { saved: true, now: Date.now(), cancelled: signal?.aborted };
            signal = undefined;
            continue;
          }
          if ('empty' in cmd) return { finishReason: 'completed', text: null };
          if ('interrupt' in cmd)
            return {
              finishReason: 'interrupted',
              text: null,
              preview: cmd.interrupt,
              interrupt: cmd.interrupt,
              actionId: cmd.actionId,
            };
          if ('preview' in cmd) {
            prepared = await observe(logger, 'preview', cmd.preview.name, () =>
              action(cmd.preview.name, context).prepare(checked ?? cmd.preview.args, context),
            );
            input = { terms: prepared.terms, now: Date.now() };
            continue;
          }
          if ('execute' in cmd) {
            if (!prepared) throw new Error('Missing preview');
            const current = prepared;
            input = await observe(logger, 'execute', cmd.execute.name, () =>
              current.commit({
                context,
                revision: cmd.revision,
                actionId: cmd.actionId,
              }),
            );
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
          if ('stop' in cmd) {
            const { stop, limitReason } = cmd;
            return { finishReason: stop, text: null, ...(limitReason && { limitReason }) };
          }
          if ('read' in cmd) {
            onProgress?.('read');
            signal?.throwIfAborted();
            const { tool } = catalog.get(cmd.read.name)!;
            if (!('invoke' in tool)) throw new Error('Expected a read');
            input = { result: await tool.invoke(checked ?? cmd.read.args, context, cmd.read.name, logger) };
            continue;
          }
          if (cmd.history.some(row => 'call' in row && !catalog.get(row.call.name)?.tool.allowed(context)))
            throw new Error('Access denied');
          const visible = new Map(
            'generate' in cmd && cmd.answerOnly ? [] : visibleTools(context, 'generate' in cmd && cmd.actionsOnly),
          );
          if ('review' in cmd && 'name' in cmd.proposal && !visible.has(cmd.proposal.name))
            throw new Error('Access denied');
          if (!prepare) throw new Error('Unexpected inference');
          const request = prepare(cmd, question, visible, {
            files,
            output: outputSchema,
          });
          if (!request) return { finishReason: 'error', text: null };
          signal?.throwIfAborted();
          const limitReason = Turn.limit_reason(
            questionBytes,
            request.bytes,
            total,
            tokenBudget,
          ) as Result['limitReason'];
          if (limitReason) return { finishReason: 'limit', limitReason, text: null };
          onProgress?.('generate' in cmd ? 'generate' : 'review');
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
          const reply = await request.send(signal);
          if (logger) {
            const tokens = usage(0, reply.tokens);
            const counts = tokens === undefined ? {} : { tokens };
            if (review) {
              const verdict =
                typeof reply.response === 'string' && review.criteria.includes(reply.response)
                  ? reply.response
                  : 'invalid';
              emit(logger, 'debug', start, { ...review.target, verdict, ...counts });
            } else emit(logger, 'debug', start, { event: 'generate', ...counts });
          }
          total = usage(total, reply.tokens);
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
          if (response === undefined || (answer && 'generate' in cmd && !response))
            return { finishReason: 'error', text: null };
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
              return { finishReason: 'error', text: null };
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
      const outcome = total === undefined ? result : { ...result, totalTokens: total };
      if (logger) finish(logger, start, operation, outcome);
      return outcome;
    } catch (error) {
      emit(logger, 'error', start, { event: 'turn', operation, failed: true });
      throw error;
    }
  }

  async function dispatch(
    row: ReturnType<typeof conversation>,
    operation: Operation,
    context: C,
    controls: Initial = {},
  ) {
    const question = operation.op === 'run' ? operation.question : '';
    return row.locked(store(controls), async (saved, fresh, save) => {
      const tools = names(context);
      const open = {
        id: row.id,
        saved,
        fresh,
        ...operation,
        tools,
        version,
        actions: Object.fromEntries(
          tools
            .filter(n => actions.has(n))
            .map(n => {
              const action = actions.get(n)!;
              return [n, { id: action.id, estimate: action[handlers].inChat }];
            }),
        ),
        now: Date.now(),
        nextId: crypto.randomUUID(),
      };
      const result = await drive(question, context, controls, { open, save });
      return row.saved ? { ...result, threadId: row.id } : result;
    });
  }

  function thread({ id }: { id?: string } = {}) {
    const row = conversation(id);
    return {
      id: row.id,
      run: <O extends ObjectSchema = ObjectSchema>(question: string, ...[options]: RunAccess<C, Controls<O>>) =>
        options && 'prior' in options
          ? Promise.resolve<Result<Output<O>>>({ finishReason: 'thread_conflict', text: null })
          : (dispatch(row, { op: 'run', question }, options?.context as C, options) as Promise<Result<Output<O>>>),
      resume: (decision: Decision, ...[options]: RunAccess<C, Cancellation & Store>) =>
        dispatch(row, resumeOperation(decision), options?.context as C, {
          signal: options?.signal,
          storage: options?.storage,
        }),
      restore: (...[options]: RunAccess<C, Store>) =>
        dispatch(row, { op: 'restore' }, options?.context as C, { storage: options?.storage }),
    };
  }

  async function decide(input: DecisionInput, context: C, options?: Cancellation & Store) {
    if (options && Object.keys(options).some(key => key !== 'context' && key !== 'storage' && key !== 'signal'))
      throw new TypeError('Only context, storage and signal are supported for decisions');
    const [key, ...extra] = Object.keys(input);
    if (!actions.size || extra.length || (key !== 'approve' && key !== 'reject'))
      throw new TypeError('Expected one decision');
    const actionId = input[key];
    const id = typeof actionId === 'string' && loadTurn().action_thread(actionId);
    if (!id || !actionId) throw new TypeError('Expected an action ID from the displayed offer');
    return dispatch(conversation(id), resumeOperation({ actionId, approved: key === 'approve' }), context, {
      signal: options?.signal,
      storage: options?.storage,
    });
  }

  return {
    hasActions: actions.size > 0,
    async direct(input: { name: string; args: unknown } | DecisionInput, ...[options]: RunAccess<C, ProposalControls>) {
      if (!('name' in input)) return decide(input, options?.context as C, options);
      if (!Object.hasOwn(input, 'name') || Object.keys(input).length !== 2 || !Object.hasOwn(input, 'args'))
        throw new TypeError('Expected name and args');
      return dispatch(
        conversation(),
        { op: 'propose', proposal: { name: input.name, args: structuredClone(input.args) } },
        options?.context as C,
        { approvalTimeoutMs: options?.approvalTimeoutMs, signal: options?.signal, storage: options?.storage },
      );
    },
    thread,
    /** Read the last saved offer or receipt without executing a tool. */
    async restore(threadId: string, ...[options]: RunAccess<C, Store>) {
      if (!threadId) throw new TypeError('Expected a thread ID');
      return dispatch(conversation(threadId), { op: 'restore' }, options?.context as C, { storage: options?.storage });
    },
    async handle(request: Request, ...[options]: RunAccess<C, HttpControls>) {
      const context = options?.context as C;
      const selected = store(options);
      const { serve } = await import('./http.js');
      return serve(
        request,
        { model: !!model, storage: !!selected, actions: actions.size > 0 },
        async (input, signal, onProgress) => {
          if (options && 'prior' in options) return { finishReason: 'thread_conflict', text: null };
          const access = { storage: options?.storage, signal };
          if ('question' in input) {
            const { instructions, ephemeral, tokenBudget, approvalTimeoutMs } = options ?? {};
            const controls = { instructions, ephemeral, tokenBudget, approvalTimeoutMs, ...access, onProgress };
            if (!selected) return drive(input.question, context, controls);
            return dispatch(conversation(input.threadId), { op: 'run', question: input.question }, context, controls);
          }
          const operation: Operation = 'restore' in input ? { op: 'restore' } : resumeOperation(input);
          return dispatch(conversation(input.threadId), operation, context, access);
        },
      );
    },
    async run<O extends ObjectSchema = ObjectSchema>(
      input: Question | DecisionInput,
      ...[options]: RunAccess<C, Initial<O>>
    ) {
      const context = options?.context as C;
      if (typeof input !== 'string') {
        if (!('question' in input)) return decide(input, context, options) as Promise<Result<Output<O>>>;
        if (
          !Object.hasOwn(input, 'threadId') ||
          !Object.hasOwn(input, 'question') ||
          typeof input.question !== 'string' ||
          typeof input.threadId !== 'string' ||
          !input.threadId ||
          Object.keys(input).length !== 2 ||
          options?.prior
        )
          throw new TypeError('Expected a thread and question');
        return dispatch(
          conversation(input.threadId),
          { op: 'run', question: input.question },
          context,
          options,
        ) as Promise<Result<Output<O>>>;
      }
      if (actions.size)
        return dispatch(conversation(), { op: 'run', question: input }, context, options) as Promise<Result<Output<O>>>;
      store(options);
      return drive(input, context, options) as Promise<Result<Output<O>>>;
    },
  };
}
