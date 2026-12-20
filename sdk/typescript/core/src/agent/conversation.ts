import type { ConversationResult, Runtime, ThreadExecution } from '../types/runtime.js';
import type { StreamSignal } from '../types/events.js';
import { acceptsEvents } from '../transport/delivery.js';
import { readTurn } from '../transport/input.js';
import { ExpiredAttachment } from '../conversation/checkpoint.js';
import { persistInput, restoreInput } from '../conversation/artifacts.js';
import { checkKeys } from '../utils/options.js';
import { checkLimitPlacement } from '../usage/invocation.js';
import { Pause } from '../tools/confirmation.js';
import type { InterruptDecision } from '../types/approval.js';
import { decision } from '../utils/decision.js';
import type { ExecutionServices } from './interrupt.js';
import { observeRun, RunContext } from './run-context.js';
import { openCheckpoint, discardCheckpoint, prepareTurn, type RunCommand } from './transition.js';
import { start } from '../utils/input.js';
import type { AgentInput } from '../types/input.js';

import { AccessRevoked } from '../tools/contract.js';
import { loadAuthorized } from './authorization.js';
import {
  enqueue,
  memoryThreadStore,
  stateStore,
  serialize,
  threadKey,
  validThreadId,
  withThreadLock,
} from '../conversation/thread-store.js';

import { Control, controlled } from '../conversation/control.js';
import type { AssistantStorage } from '../conversation/store.js';
import {
  resolve,
  owner,
  priorDialogue,
  type HttpOptions,
  type ResolvedRequest,
  type ExecutionOptions,
  type RunOptions,
  type ThreadOptions,
  type ThreadRunOptions,
} from './request.js';
import { finishTurn } from './turn.js';
import type { RunResult } from '../types/result.js';
import { TurnError } from '../usage/with-usage.js';
import { runSignal, InvalidAdmission, UnsupportedMedia } from '../usage/limits.js';

function isRequest(message: AgentInput | Request): message is Request {
  return typeof Request !== 'undefined' && message instanceof Request;
}

type Submission = RunCommand | { kind: 'http'; request: Request; canResume?: boolean };

function commandFor(message: AgentInput | Request): Submission {
  return isRequest(message) ? { kind: 'http', request: message } : start(message);
}

export function bindAgent(
  runtime: Runtime,
  options: {
    execution?: ExecutionServices;
    storage?: AssistantStorage;
    availableTools: ReturnType<typeof import('../tools/access.js').toolAvailability>;
  },
) {
  const store = stateStore(options.storage?.conversations ?? memoryThreadStore());
  const titles = new Map(runtime.catalog.flatMap(t => (t.title ? [[t.name, t.title] as const] : [])));

  function open(
    id: string | null,
    fresh: boolean,
    identity: { scope?: readonly string[] } | undefined,
    prior?: ReturnType<typeof priorDialogue>,
  ) {
    const scope = identity && owner(identity);
    if (identity && options.storage?.conversations && !scope)
      throw new TypeError('Supply a trusted scope for this conversation');
    if (id === null && options.execution) throw new TypeError('Durable execution requires a thread');
    const lock = id === null ? undefined : threadKey(id, scope);
    async function submit(
      input: Submission,
      settings: ExecutionOptions,
      emit?: (event: StreamSignal) => void,
      control?: Control,
    ): Promise<RunResult> {
      if (options.execution?.checkpoints && settings.output !== undefined)
        throw new InvalidAdmission('Durable execution requires a text turn');
      const request = resolve(settings);
      // Capture limits before awaiting an untrusted request body.
      request.signal = runSignal(
        request.limits?.timeoutMs,
        request.signal,
        input.kind === 'http' ? input.request.signal : undefined,
        control?.signal,
      );
      if (control && request.signal) control.signal = request.signal;
      // Reserve the local queue before reading a POST. Take the storage lock only after validation.
      const run = () => dispatch(input, request, emit, control);
      if (input.kind !== 'http' || !lock) return run();
      return enqueue(store, lock, run, {
        signal: request.signal ?? input.request.signal,
        cancelled: () => finishTurn(id, undefined, { errorCode: 'cancelled' }),
      });
    }

    async function dispatch(
      input: Submission,
      request: ResolvedRequest,
      emit?: (event: StreamSignal) => void,
      control?: Control,
    ): Promise<RunResult> {
      const { execution } = options;
      let command: RunCommand;
      if (input.kind === 'http') {
        const parsed = await readTurn(input.request, request.signal ?? input.request.signal, input.canResume === true);
        if (typeof parsed === 'string') return finishTurn(id, undefined, { errorCode: parsed });
        command = parsed;
      } else {
        command = input;
      }
      if (
        request.limits?.maxOutputTokens !== undefined &&
        runtime.supportsMaxOutputTokens === false &&
        command.kind !== 'resume'
      )
        throw new InvalidAdmission('This provider does not support maxOutputTokens');
      const { signal } = request;
      if (command.kind === 'start' && !command.input.trim())
        return finishTurn(id, undefined, { errorCode: 'invalid_request' });
      const attachments = command.kind === 'start' ? command.media : undefined;
      const artifacts = options.storage?.artifacts;
      let tiers: NonNullable<ThreadExecution['media']>['tiers'] | undefined;
      try {
        tiers = attachments && (await runtime.mediaTiers?.(attachments));
        if (attachments && !tiers) throw new UnsupportedMedia('Attachments require a media-capable provider');
        if (attachments && execution && (!execution.checkpoints || !artifacts))
          throw new UnsupportedMedia('Durable attachments require checkpoints and storage.artifacts');
      } catch (error) {
        if (input.kind === 'http' && error instanceof UnsupportedMedia)
          return finishTurn(id, undefined, { errorCode: 'unsupported_media_type' });
        throw error;
      }
      let result: ConversationResult | undefined;
      let interrupted: TurnError | undefined;
      async function execute(run: RunContext): Promise<RunResult> {
        const { observation, request } = run;
        observation.titles = titles;
        observation.interrupts = !!execution?.interrupts;
        const session = await loadAuthorized(
          lock ? store : undefined,
          lock ?? run.runId,
          request,
          options.availableTools,
          execution?.checkpoints ? 'checkpoint' : undefined,
        );
        if (!session) return finishTurn(id, undefined, { errorCode: 'forbidden' });
        observation.maxParallelReads = request.limits?.maxParallelReads;
        const { signal } = run;
        const { key, context, activeNames } = session;
        if (!fresh && !session.state) return finishTurn(id, undefined, { errorCode: 'thread_not_found' });
        if (fresh && session.state) return finishTurn(id, undefined, { errorCode: 'thread_conflict' });
        observation.reauthorize = session.reauthorize;
        const policy = execution?.checkpoints;
        run.restoreIdentity(session.state);
        let media = attachments && tiers ? { ...attachments, tiers } : undefined;
        const ready = await prepareTurn(id, command, session, store, execution, observation, async row => {
          if (!row.attachment) return true;
          if (!artifacts || !runtime.mediaTiers) return false;
          const input = await restoreInput(artifacts, session.history, row.attachment, row.message);
          if (!input) return false;
          media = { ...input, tiers: await runtime.mediaTiers(input) };
          return true;
        });
        if ('finishReason' in ready) return ready;
        const { state = prior, message } = ready;
        signal.throwIfAborted();
        if (policy)
          openCheckpoint(policy, store, session, ready, observation, () => {
            fresh = false;
          });
        if (attachments && artifacts && observation.journal) {
          const row = observation.journal.row;
          row.attachment = await persistInput(artifacts, session.history, attachments, row.expiresAt);
          signal.throwIfAborted();
          if (row.expiresAt <= Date.now()) return finishTurn(id, undefined, { errorCode: 'thread_conflict' });
        }
        try {
          result = await runtime.run(
            message,
            {
              ...request,
              media,
              context,
              observation,
              activeNames,
            },
            structuredClone(state),
          );
        } catch (error) {
          if (error instanceof TurnError && error.cause instanceof AccessRevoked)
            return finishTurn(id, error, { errorCode: 'forbidden' });
          if (error instanceof TurnError && error.cause instanceof ExpiredAttachment)
            return finishTurn(id, error, { errorCode: 'thread_conflict' });
          if (error instanceof TurnError && error.cause instanceof Pause) {
            interrupted = error;
            signal.throwIfAborted();
            if (id === null || !execution?.interrupts) return finishTurn(id, error, { errorCode: 'forbidden' });
            try {
              if (observation.reauthorize) await observation.reauthorize();
            } catch (denial) {
              if (denial instanceof AccessRevoked) return finishTurn(id, error, { errorCode: 'forbidden' });
              throw denial;
            }
            signal.throwIfAborted();
            const paused = await execution.pause(
              id,
              session,
              state,
              control?.question(message) ?? message,
              error.cause,
              error,
              observation.journal,
            );
            if (paused.finishReason !== 'interrupted') return paused;
            fresh = false;
            if (paused.interrupt.expiresAt <= Date.now())
              return finishTurn(id, error, { errorCode: 'thread_conflict' });
            observation.notify({ type: 'interrupt.created', runId: observation.runId });
            return paused;
          }
          throw error;
        }
        signal.throwIfAborted();
        if (result.errorCode)
          return finishTurn(id, result, {
            errorCode: result.errorCode,
            maxStepsReached: result.maxStepsReached,
          });
        const output = request.output;
        if (output && observation.receipt) {
          await output.validate(result.reply);
          signal.throwIfAborted();
        }
        const structured = output?.result(result.reply);
        if (request.output && !structured) return finishTurn(id, result, { errorCode: 'exhausted' });
        control?.close();
        const committed = control?.commit(result.state, message) ?? result.state;
        if (id !== null) await store.save(key, committed);
        fresh = false;
        return finishTurn(id, result, { text: result.reply, structured });
      }
      return observeRun(
        request.onEvent,
        signal,
        async observation => {
          const run = new RunContext(id, observation, request, command, control);
          emit?.(observation.streamStart(run.threadId));
          try {
            const schedule = input.kind === 'http' ? withThreadLock : serialize;
            const result = await (lock ? schedule(store, lock, () => execute(run)) : execute(run));
            return run.finish(result);
          } catch (error) {
            if (error instanceof InvalidAdmission) throw error;
            return run.finish(
              finishTurn(id, result ?? interrupted ?? (error instanceof TurnError ? error : undefined), {
                errorCode: run.signal.aborted ? 'cancelled' : 'internal_error',
              }),
            );
          }
        },
        emit,
      );
    }
    async function discard(runId: string, settings: Pick<ExecutionOptions, 'context' | 'signal'> = {}) {
      checkLimitPlacement(settings);
      const policy = options.execution?.checkpoints;
      if (!lock || !scope || !policy || !runId || typeof runId !== 'string') return false;
      checkKeys(settings, ['context', 'signal'], 'discard');
      const request = resolve(settings);
      const { signal } = request;
      return serialize(store, lock, async () => {
        signal?.throwIfAborted();
        if (fresh) return false;
        const session = await loadAuthorized(store, lock, request, options.availableTools, 'discard');
        if (!session) return false;

        return discardCheckpoint(policy, store, session, runId);
      });
    }
    async function pending(settings: Pick<ExecutionOptions, 'context' | 'signal'> = {}) {
      checkKeys(settings, ['context', 'signal'], 'pending');
      const execution = options.execution;
      if (!lock || !execution?.interrupts) return;
      const request = resolve(settings);
      return serialize(store, lock, async () => {
        const session = await loadAuthorized(
          store,
          lock,
          request,
          options.availableTools,
          execution.checkpoints ? 'checkpoint' : undefined,
        );
        if (session?.state) return execution.pending(session);
      });
    }
    return { submit, discard, pending };
  }

  function thread(identity: ThreadOptions = {}) {
    checkLimitPlacement(identity);
    checkKeys(identity, ['id', 'scope'], 'thread');
    const existing = identity.id;
    const id = existing === undefined ? crypto.randomUUID() : existing;
    if (id === null) throw new TypeError('A thread requires an ID');
    const { submit, discard, pending } = open(id, existing === undefined, identity);
    function checkThreadOptions(settings: ThreadRunOptions) {
      if ('session' in settings || 'threadId' in settings || 'scope' in settings || 'prior' in settings)
        throw new TypeError('A thread already owns its ID, scope and history');
    }
    async function run(
      message: AgentInput | Request,
      settings: ThreadRunOptions = {},
      emit?: (event: StreamSignal) => void,
      control?: Control,
    ) {
      checkThreadOptions(settings);
      return submit(commandFor(message), settings, emit, control);
    }
    return {
      id,
      ...(options.execution?.checkpoints && {
        discard,
        recover(runId: string, settings: ThreadRunOptions = {}) {
          checkThreadOptions(settings);
          if (typeof runId !== 'string' || !runId || 'output' in settings)
            throw new TypeError('Invalid recovery options');
          return submit({ kind: 'recover', runId }, settings);
        },
      }),
      ...(options.execution?.interrupts && {
        pending,
        resume(input: InterruptDecision, settings: ThreadRunOptions = {}) {
          checkThreadOptions(settings);
          if ('output' in settings) throw new TypeError('Invalid resume options');
          return submit({ kind: 'resume', decision: decision(input) }, settings);
        },
      }),
      run: (message: AgentInput | Request, settings?: ThreadRunOptions) => run(message, settings),
      runStreamed: (message: AgentInput | Request, settings?: ThreadRunOptions) =>
        controlled((emit, control) => run(message, settings, emit, control)),
    };
  }

  // Read options directly: class accessors and non-enumerable fields are valid too.
  async function run(
    message: AgentInput | Request,
    settings: RunOptions = {},
    emit?: (event: StreamSignal) => void,
    control?: Control,
  ) {
    if ('session' in settings || 'threadId' in settings)
      throw new TypeError('Use agent.thread({ id }) to continue a conversation');
    if ('scope' in settings) throw new TypeError('Only threads and HTTP requests accept scope');
    return open(null, true, undefined, priorDialogue(settings.prior)).submit(
      commandFor(message),
      settings,
      emit,
      control,
    );
  }
  async function handle(request: Request, settings: HttpOptions = {}) {
    if ('output' in settings) throw new TypeError('Use run with an explicit output projection');
    if ('prior' in settings) throw new TypeError('Use run with external history');
    const { session } = settings;
    if (
      session !== undefined &&
      (!session || typeof session !== 'object' || Array.isArray(session) || settings.threadId !== undefined)
    )
      throw new TypeError('Supply a mutable chat session or a thread ID');
    const threadId = session ? session.threadId : settings.threadId;
    if (session && threadId !== undefined && typeof threadId !== 'string')
      throw new TypeError('Invalid session thread ID');
    async function deliver(emit?: (event: StreamSignal) => void, control?: Control) {
      if (threadId != null && !validThreadId(threadId))
        return finishTurn(crypto.randomUUID(), undefined, { errorCode: 'thread_not_found' });
      const { submit } = open(threadId === undefined ? crypto.randomUUID() : threadId, threadId == null, settings);
      const canResume = threadId != null && !!options.execution?.interrupts;
      return submit({ kind: 'http', request, canResume }, settings, emit, control);
    }
    // A streaming response can expose a provisional ID before the first save.
    const response =
      (!session || threadId !== undefined) && acceptsEvents(request)
        ? await controlled(deliver).toResponse()
        : (await deliver()).toResponse();
    if (session) {
      if (response.status === 404) delete session.threadId;
      else if (threadId === undefined && response.ok) {
        const id = response.headers.get('X-Thread-Id');
        if (id) session.threadId = id;
      }
    }
    return response;
  }
  if (options.execution) return { handle, thread };
  return {
    handle,
    thread,
    run: (message: AgentInput | Request, settings?: RunOptions) => run(message, settings),
    runStreamed: (message: AgentInput | Request, settings?: RunOptions) =>
      controlled((emit, control) => run(message, settings, emit, control)),
  };
}
