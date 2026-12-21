import type { ExecutionConfig } from '../conversation/thread-store.js';
import writePolicy from '../tools/write-policy.js';
import { policy as runtimePolicy, policyText } from '../wasm.js';
import { encode } from '../utils/json.js';
import { validatePreview } from '../tools/preview.js';
import { completedAction, unknownAction, unexecutedAction } from '../tools/receipt.js';
import { restore, snapshot, type Conversation } from '../context/conversation.js';
import { type Write, type ThreadState, type Receipt } from '../conversation/thread-state.js';
import type { StateStore } from '../conversation/thread-store.js';
import type { Observation } from '../conversation/observation.js';
import { reconcilers, resolveWrite, resumable, RenewApproval, type Pause } from '../tools/confirmation.js';
import type { InterruptDecision } from '../types/approval.js';
import type { Runtime } from '../types/runtime.js';
import type { TurnAccounting } from '../types/result.js';
import { AccessRevoked } from '../tools/contract.js';
import type { AuthorizedThread } from './authorization.js';
import { finishTurn, type TurnResult } from './turn.js';

function append(state: Conversation | undefined, message: string, reply: string) {
  const history = restore(state) ?? { messages: [], observations: [] };
  const messages = [...history.messages, message, reply];
  return snapshot({ ...history, messages }, state?.checkpoint);
}

export type ExecutionServices = NonNullable<ReturnType<typeof executionFor>>;
export function executionFor(settings: ExecutionConfig | undefined, { catalog }: Runtime, store: StateStore) {
  if (settings === undefined) return;
  if (!settings || typeof settings !== 'object' || typeof store.withLock !== 'function')
    throw new TypeError('Durable execution requires a durable conversation store with withLock');
  const handlers = new Map<string, NonNullable<ReturnType<typeof resumable.get>>>();
  for (const operation of catalog) {
    const handler = resumable.get(operation);
    if (handler) handlers.set(operation.name, handler);
  }
  const { version, ttlMs = writePolicy.approvalTtlMs } = settings;
  if (!handlers.size) throw new TypeError('Versioned threads require an action');
  if (
    typeof version !== 'string' ||
    !version.trim() ||
    !Number.isSafeInteger(ttlMs) ||
    ttlMs < 1 ||
    !Number.isSafeInteger(Date.now() + ttlMs)
  )
    throw new TypeError('Expected version and a positive ttlMs');
  function displayPreview(name: string, { changes, warnings }: import('../tools/preview.js').ToolPreview) {
    const title = catalog.find(tool => tool.name === name)?.title;
    return {
      ...(title && { title }),
      ...(Object.keys(changes).length && { changes }),
      ...(warnings && { warnings }),
    };
  }
  const notExecuted = 'Action was not executed. Submit a new request to proceed.';
  return {
    // Only immediate writes need a separate claim. A confirmed write already
    // has an interrupt ID and uses the approval record below.
    boundary(key: string, state: Conversation | undefined, saved: () => void) {
      const base = state ?? snapshot({ messages: [] });
      const expiresAt = Date.now() + ttlMs;
      let write: Write | undefined;
      return (name: string) => {
        if (!handlers.has(name)) return;
        let claimed: Write | undefined;
        return {
          expiresAt,
          async claim() {
            if (write || Date.now() >= expiresAt) throw new Error('Invalid write claim');
            claimed = write = { name, key: crypto.randomUUID(), version, state: 'claimed' };
            await store.save(key, { ...base, interrupt: undefined, write });
            saved();
            return claimed.key;
          },
          async release() {
            if (!claimed || claimed !== write) return;
            await store.save(key, base);
            write = undefined;
          },
          async complete() {
            if (!claimed || claimed !== write) throw new Error('Missing write claim');
            await store.save(key, { ...base, interrupt: undefined, write: { ...claimed, state: 'completed' } });
          },
        };
      };
    },
    pending(session: AuthorizedThread) {
      const command = session.state?.interrupt;
      if (!command || (command.state !== 'pending' && command.state !== 'claimed')) return;
      const { interruptId, name } = command;
      if (
        command.version !== version ||
        !handlers.has(name) ||
        (session.activeNames && !session.activeNames.includes(name))
      )
        return;
      if (command.state === 'claimed') return { status: 'outcome_unknown' as const, interruptId };
      const { summary, expiresAt } = command;
      if (!Number.isSafeInteger(expiresAt) || expiresAt <= Date.now()) return;
      try {
        const preview = validatePreview(JSON.parse(command.previewJson));
        if (preview.summary === summary) return { interruptId, summary, expiresAt, ...displayPreview(name, preview) };
      } catch {
        // Never expose a malformed saved preview.
      }
    },
    async reconcile(
      id: string,
      session: AuthorizedThread,
      state: ThreadState,
      claim: Write | Extract<Receipt, { state: 'claimed' }>,
      observation: Observation,
    ): Promise<TurnResult> {
      const { key, activeNames: allowed, context, signal } = session;
      const conflict = () => finishTurn(id, undefined, { errorCode: 'thread_conflict' });
      const { name } = claim;
      if (claim.version !== version || !handlers.has(name) || (allowed && !allowed.includes(name))) return conflict();
      const immediate = 'key' in claim;
      const idempotencyKey = immediate ? claim.key : claim.interruptId;
      let status: 'completed' | 'not_executed' = 'completed';
      let text = completedAction;
      if (claim.state === 'claimed') {
        const action = catalog.find(t => t.name === name);
        const reconcile = action && reconcilers.get(action);
        observation.receipt = unknownAction;
        if (!reconcile) return conflict();
        signal?.throwIfAborted();
        const resolution = resolveWrite(await reconcile({ idempotencyKey, context, abortSignal: signal }));
        if (resolution.state === 'conflict') return conflict();
        try {
          await session.reauthorize?.();
        } catch (error) {
          if (!(error instanceof AccessRevoked)) throw error;
          return finishTurn(id, undefined, { errorCode: 'forbidden' });
        }
        if (resolution.state === 'invalidated') {
          status = 'not_executed';
          text = notExecuted;
        } else text = resolution.text ?? completedAction;
      }
      signal?.throwIfAborted();
      if (immediate) {
        // A receipt for an earlier write cannot answer a new question.
        observation.receipt =
          status === 'completed'
            ? 'Previous action completed. New request not processed.'
            : 'Previous action was not executed. New request not processed.';
        await store.save(key, { ...state, write: undefined });
        return conflict();
      }
      observation.receipt = text;
      await store.save(key, {
        ...append(state, 'Confirmed.', text),
        interrupt: { interruptId: idempotencyKey, state: status },
      });
      return finishTurn(id, undefined, { text, actionStatus: status });
    },
    async pause(
      id: string,
      session: AuthorizedThread,
      state: ThreadState | undefined,
      message: string,
      pause: Pause,
      accounting: TurnAccounting,
    ): Promise<TurnResult> {
      const { key } = session;
      const { nameOfTool: name, input, args, confirmation } = pause;
      if (!handlers.has(name)) throw new TypeError('Unknown interrupt action');
      const interrupt = {
        interruptId: crypto.randomUUID(),
        summary: confirmation.summary,
        expiresAt: Date.now() + ttlMs,
      };
      const next: ThreadState = {
        ...append(state, message, 'Awaiting confirmation. No action taken.'),
        interrupt: {
          ...interrupt,
          state: 'pending',
          version,
          previewJson: encode(confirmation),
          name,
          input,
          args,
        },
      };
      if (interrupt.expiresAt <= Date.now()) return finishTurn(id, accounting, { errorCode: 'thread_conflict' });
      await store.save(key, next);
      return finishTurn(id, accounting, {
        interrupt: { ...interrupt, ...displayPreview(name, confirmation) },
      });
    },
    async resume(
      id: string,
      session: AuthorizedThread,
      state: ThreadState,
      answer: InterruptDecision,
      observation: Observation,
    ): Promise<TurnResult> {
      const { key, activeNames: allowed, context, signal } = session;
      const command = state.interrupt;
      const { interruptId, approved } = answer;
      function fail(errorCode: 'invalid_request' | 'forbidden' | 'thread_conflict' | 'internal_error' | 'cancelled') {
        return finishTurn(
          id,
          { usage: { totalTokens: 0, cost: 0, calls: [] }, trace: observation.trace() },
          { errorCode },
        );
      }
      if (!command || command.interruptId !== interruptId) return fail('invalid_request');
      if (command.state === 'claimed')
        return approved ? this.reconcile(id, session, state, command, observation) : fail('thread_conflict');
      if (command.state === 'not_executed')
        return approved
          ? finishTurn(id, undefined, { text: notExecuted, actionStatus: 'not_executed' })
          : fail('thread_conflict');
      const expired =
        command.state === 'pending' && (!Number.isSafeInteger(command.expiresAt) || command.expiresAt <= Date.now());
      const core = runtimePolicy(command.state);
      const decision = policyText(core, core.resume(approved, command.interruptId === interruptId, expired));
      if (decision === 'mismatch') return fail('invalid_request');
      const done = (text: string) =>
        finishTurn(
          id,
          { usage: { totalTokens: 0, cost: 0, calls: [] }, trace: observation.trace() },
          { text, actionStatus: approved ? 'completed' : 'declined' },
        );
      const declined = 'Action declined. No action taken.';
      if (decision === 'acknowledge') return done(approved ? completedAction : declined);
      if (command.state !== 'pending' || !['approve', 'decline', 'expired'].includes(decision))
        return fail('thread_conflict');
      let resolved = false;
      const save = async (status: Exclude<Receipt['state'], 'not_executed'>, text?: string) => {
        const next: ThreadState = {
          ...(text ? append(state, approved ? 'Confirmed.' : 'Declined.', text) : state),
          interrupt:
            status === 'claimed'
              ? {
                  interruptId,
                  state: status,
                  name: command.name,
                  version,
                }
              : { interruptId, state: status },
        };
        await store.save(key, next);
        if (!resolved && status !== 'completed') {
          resolved = true;
          observation.notify({
            type: 'interrupt.resolved',
            runId: observation.runId,
            resolution: status === 'claimed' ? 'approved' : status,
          });
        }
      };
      if (decision === 'expired') {
        await save('expired');
        return fail('thread_conflict');
      }
      if (decision === 'decline') {
        await save('declined', declined);
        return done(declined);
      }
      let preview;
      try {
        preview = validatePreview(JSON.parse(command.previewJson));
      } catch {
        await save('invalidated');
        return fail('forbidden');
      }
      const handler = handlers.get(command.name);
      if (command.version !== version) return fail('thread_conflict');
      if (!handler || (allowed && !allowed.includes(command.name))) {
        await save('invalidated');
        return fail('forbidden');
      }
      signal?.throwIfAborted();
      // Persist the claim before crossing the external write boundary. Never replay
      // an indeterminate result, even if the worker dies before saving the receipt.
      try {
        const text = await observation.dispatch({ name: command.name, args: undefined }, signal, async () => {
          observation.receipt = unexecutedAction;
          const accepted = await handler(
            { ...command, preview },
            { context, toolCallId: crypto.randomUUID(), abortSignal: signal },
            async () => {
              if (Date.now() >= command.expiresAt) throw new Expired();
              await save('claimed');
              if (observation.reauthorize) await observation.reauthorize();
              if (Date.now() >= command.expiresAt) throw new Expired();
            },
            () => {
              observation.receipt = unknownAction;
            },
          );
          return accepted || undefined;
        });
        if (!text) {
          await save('invalidated');
          return fail(signal?.aborted ? 'cancelled' : 'forbidden');
        }
        observation.receipt = completedAction;
        await save('completed', text);
        return signal?.aborted ? fail('cancelled') : done(text);
      } catch (error) {
        if (error instanceof RenewApproval) {
          try {
            signal?.throwIfAborted();
            if (observation.reauthorize) await observation.reauthorize();
            signal?.throwIfAborted();
            if (Date.now() >= command.expiresAt) throw new Expired();
          } catch {
            await save('invalidated');
            return fail(signal?.aborted ? 'cancelled' : 'forbidden');
          }
          const interrupt = {
            interruptId: crypto.randomUUID(),
            summary: error.preview.summary,
            expiresAt: command.expiresAt,
          };
          await store.save(key, {
            ...state,
            interrupt: {
              ...command,
              ...interrupt,
              previewJson: encode(error.preview),
            },
          });
          return finishTurn(
            id,
            { usage: { totalTokens: 0, cost: 0, calls: [] }, trace: observation.trace() },
            { interrupt: { ...interrupt, ...displayPreview(command.name, error.preview) } },
          );
        }
        if (error instanceof AccessRevoked) {
          await save('invalidated');
          return fail('forbidden');
        }
        if (error instanceof Expired) {
          await save('expired');
          return fail('thread_conflict');
        }
        return fail(signal?.aborted ? 'cancelled' : 'internal_error');
      }
    },
  };
}
class Expired extends Error {}
