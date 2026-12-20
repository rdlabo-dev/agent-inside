import type { ToolDefinition, ReadTool, ActionProjection, ToolContext, ActionContext } from '../types/tool.js';
import { record, encode, jsonSnapshot } from '../utils/json.js';
import {
  inspectAction,
  expectedHash,
  previewHash,
  PreviewMismatch,
  type ActionPolicy,
  type HostApproval,
  type ToolPreview,
} from './preview.js';
import policy from './write-policy.js';
import { wireValue } from '../context/outputs.js';
import { parseArguments, type ToolInput, type ArgumentsOf } from './input.js';
import { completedAction, operationReceipt, unexecutedAction, unknownAction, renderReceipt } from './receipt.js';
import { approvalKey, reconcilers, writeBoundary, RenewApproval, Pause, resumable } from './confirmation.js';
import { checkReadOutput, toolOutcomes } from './outcomes.js';
import { snapshotArguments, agentInput } from './arguments.js';
import { hasUndeclaredFields, lostUnionFields, toolSchema, type SchemaView } from './schema.js';
import { AccessRevoked, available, type Availability, ToolKind } from './contract.js';
import { acceptArguments, parsedArguments, lostTargets } from './arguments.js';
import type { ToolCall } from '../types/tool.js';

// The handler receives validated input; an executable definition is a
// TurnTool with the same execute(call, context) contract as runTurn, where
// undefined rejects the call for a retry. Handlers may be sync or async.
export function defineTerminalTool<S extends ToolInput, Context = unknown, Reply = never, Name extends string = string>(
  name: Name,
  description: string,
  schema: S,
  execute: (args: ArgumentsOf<S>, context: Context) => Reply | Promise<Reply>,
  io: SchemaView = 'model',
  snapshot?: (value: ArgumentsOf<S>) => ArgumentsOf<S>,
): ToolDefinition<Context, Reply> & { name: Name } {
  if (typeof name !== 'string' || !schema || description === undefined) throw new TypeError('Missing tool definition');
  const declaration = { name, description, ...toolSchema(schema, io) };
  const parse = async (call: ToolCall) => {
    if (io !== 'model') return parseArguments(schema, call.args);
    const unions = new Set<object>();
    const invalid = { success: false as const, issues: [] };
    if (hasUndeclaredFields(declaration.parameters, call.args, unions)) return invalid;
    const parsed = await parseArguments(schema, call.args);
    if (parsed.success && lostUnionFields(unions, call.args, parsed.data)) {
      lostTargets.add(call);
      return invalid;
    }
    return parsed;
  };
  return {
    ...declaration,
    async validate(call: ToolCall, invalid?: (fields: string[]) => void) {
      const parsed = await parse(call);
      if (parsed.success) return acceptArguments(call, schema, snapshot ? snapshot(parsed.data) : parsed.data);
      // Never forward argument values, custom messages or client-supplied keys.
      if (invalid) {
        const fields = parsed.issues.map(({ path }) => {
          const key = path?.[0];
          return typeof key === 'object' ? key.key : key;
        });
        invalid(Object.keys(declaration.parameters.properties ?? {}).filter(key => fields.includes(key)));
      }
      return false;
    },
    async execute(call: ToolCall, context: Context) {
      const parsed = parsedArguments<ArgumentsOf<S>>(call, schema) ?? (await parse(call));
      return parsed.success ? execute(parsed.data, context) : undefined;
    },
  };
}

function executionContext(ctx: unknown, id?: string): ToolContext<unknown> {
  const source = ctx && typeof ctx === 'object' ? ctx : {};
  return {
    toolCallId: id || crypto.randomUUID(),
    context: 'context' in source ? source.context : undefined,
    ...('progress' in source &&
      typeof source.progress === 'function' && {
        progress: source.progress as ToolContext<unknown>['progress'],
      }),
    abortSignal: 'abortSignal' in source && source.abortSignal instanceof AbortSignal ? source.abortSignal : undefined,
  };
}

export function defineRead<S extends ToolInput, Name extends string, Facts>(
  name: Name,
  description: string,
  schema: S,
  lookup: (args: ArgumentsOf<S>, options: ToolContext<unknown>) => Facts | Promise<Facts>,
  io: SchemaView,
  snapshotInput?: (value: ArgumentsOf<S>) => ArgumentsOf<S>,
): ReadTool & { name: Name } {
  function read(args: ArgumentsOf<S>, { options, snapshot }: { options: ToolContext<unknown>; snapshot?: ToolCall }) {
    const value = lookup(args, options);
    if (!snapshot) return value;
    // Snapshot synchronous results before a sibling read can reuse the same object.
    const asynchronous = typeof (value as PromiseLike<unknown> | null)?.then === 'function';
    const capture = (result: unknown) => {
      checkReadOutput(snapshot, result, asynchronous);
      return wireValue(result);
    };
    return asynchronous ? Promise.resolve(value).then(capture) : capture(value);
  }
  const { execute, ...definition } = defineTerminalTool(name, description, schema, read, io, snapshotInput);
  return {
    ...definition,
    async validate(call, invalid) {
      if (!(await definition.validate(call, invalid))) return false;
      snapshotArguments(call);
      return true;
    },
    read(call, ctx) {
      const options = executionContext(ctx, call.id);
      const snapshot = io === 'model' && agentInput(call) !== undefined ? call : undefined;
      return execute(call, { options, snapshot });
    },
  };
}

const project = Symbol('public action fields');

export function isOperation(tool: object): boolean {
  return 'operationKind' in tool;
}

// Host-facing terminal replies can contain private results. Every model adapter must
// cross this boundary before preparing evidence or recording observations.
export async function modelOutput(
  tool: object,
  outcome: unknown,
  authorizeOutput?: () => Promise<void>,
): Promise<unknown> {
  if (!isOperation(tool)) return outcome;
  if (!outcome || typeof outcome !== 'object' || !('status' in outcome)) return undefined;
  const { status } = outcome;
  if (status === 'confirmation_required' || status === 'proposed') return { status };
  if (status !== 'completed') return undefined;
  if (project in outcome && typeof outcome[project] === 'function') {
    try {
      const projection = await outcome[project]();
      if (record(projection)) {
        const fields: Record<string, unknown> = JSON.parse(encode(projection, 'projection'));
        if (!authorizeOutput) return { ...fields, status };
        await authorizeOutput();
        return { status, output: fields };
      }
    } catch {
      // The write already succeeded. Never retry it or expose a projection error.
    }
    if (authorizeOutput) return { status, outputOmitted: true };
  }
  return { status };
}

// Keep the read-only inspection path off the model-facing operation.
export const previewers = new WeakMap<
  object,
  (call: ToolCall, ctx: unknown) => Promise<{ preview: Omit<ToolPreview, 'revision'>; hash: string }>
>();
// Protocol adapters can distinguish preflight errors from uncertain writes.
export const consumeApproval = Symbol('host approval');
export const actionStart = Symbol('action start');
type DispatchObserver = { [actionStart]?: (key?: string) => void };
// The model may propose arguments. Only the host can approve a mutation.
// Authorization, confirmation receipts and idempotency keys belong to the host.
// Keep the operation outcome even if a later projection or draft fails.
function tracked<T extends { status: 'completed' | 'proposed' | 'confirmation_required' }>(
  execute: (call: ToolCall, ctx: unknown) => Promise<T | undefined>,
) {
  return async (call: ToolCall, ctx: unknown) => {
    const value = await execute(call, ctx);
    if (value) toolOutcomes.get(call)?.end(value.status, operationReceipt({ status: value.status }));
    return value;
  };
}
export function defineAction<S extends ToolInput, Name extends string, Result>(
  name: Name,
  description: string,
  schema: S,
  options: ActionPolicy<ArgumentsOf<S>, unknown> & {
    enabled?: Availability;
    reconcile?: import('./confirmation.js').Reconcile<unknown>;
    reply?: (result: Result) => string;
    toModelOutput?: ActionProjection<Result>;
    execute(args: ArgumentsOf<S>, options: ActionContext<unknown>): Result | Promise<Result>;
  },
  io: SchemaView,
) {
  function dispatch(args: ArgumentsOf<S>, request: ToolContext<unknown>, key?: string, preview?: ToolPreview) {
    if (options.approval === undefined && (!preview?.revision || !key))
      throw new Error('Missing approved operation ID or revision');
    return options.execute(preview ? structuredClone(args) : args, {
      ...request,
      ...(key ? { idempotencyKey: key } : {}),
      ...(preview ? { expectedVersion: preview.revision } : {}),
    });
  }
  function reply(result: Result) {
    try {
      const text: unknown = options.reply?.(result);
      if (text instanceof Promise) void text.catch(() => {});
      if (typeof text === 'string' && text.trim()) return text;
    } catch {
      // Formatting cannot undo the write.
    }
    return completedAction;
  }
  const boundary = Symbol();
  const waiting = new WeakMap<object, ToolPreview>();
  function conflict(result: unknown) {
    return record(result) && Object.keys(result).length === 1 && result.status === 'version_conflict';
  }
  const tool = defineTerminalTool(
    name,
    description,
    schema,
    async (args, { ctx, id, reauthorize }: { ctx: unknown; id?: string; reauthorize?: () => Promise<void> }) => {
      const request = executionContext(ctx, id);
      const inspection = await inspectAction(options, args, request);
      const { requirement, preview } = inspection;
      const hash = (ctx as { [expectedHash]?: string })?.[expectedHash];
      if (hash !== undefined && hash !== (await previewHash(name, args, inspection))) throw new PreviewMismatch();
      const consume = (ctx as { [consumeApproval]?: HostApproval })?.[consumeApproval];
      const required = !!consume || requirement === 'required';
      let hostKey: string | undefined;
      if (consume && preview) {
        if (!available(options.enabled, request.context)) throw new AccessRevoked();
        if (reauthorize) await reauthorize();
        request.abortSignal?.throwIfAborted();
        hostKey = await consume(name, structuredClone(args), structuredClone(preview));
        request.abortSignal?.throwIfAborted();
        if (typeof hostKey !== 'string' || !hostKey.trim()) hostKey = undefined;
        if (hostKey) {
          if (reauthorize) await reauthorize();
          request.abortSignal?.throwIfAborted();
          const current = await inspectAction(options, args, request);
          const changed = !current.preview || approvalKey(preview) !== approvalKey(current.preview);
          if (hash !== undefined && (current.requirement !== requirement || changed)) throw new PreviewMismatch();
          if (current.requirement !== requirement) throw new Error('Operation not permitted');
          if (changed) hostKey = undefined;
        }
      }
      const approved = !required || !!hostKey;
      request.abortSignal?.throwIfAborted();
      const journal = (ctx as { [boundary]?: ReturnType<typeof writeBoundary.get> } | undefined)?.[boundary];
      const step = policy.approval[approved === true ? 'approved' : 'pending'][journal ? 'journaled' : 'direct'];
      function confirmation(display?: ToolPreview) {
        const outcome = { status: 'confirmation_required' as const, proposal: { name, args } };
        if (display) waiting.set(outcome, display);
        return outcome;
      }
      if (step === 'confirm') return confirmation(preview);
      const key = step === 'claim' ? await journal!.claim() : hostKey;
      // Approval and a durable claim can both outlive a grant.
      if (reauthorize) await reauthorize();
      if (journal && (request.abortSignal?.aborted || Date.now() >= journal.expiresAt)) {
        throw new Error('Cancelled or expired before dispatch');
      }
      request.abortSignal?.throwIfAborted();
      if (!available(options.enabled, request.context)) throw new AccessRevoked();
      (ctx as DispatchObserver | undefined)?.[actionStart]?.(key);
      request.abortSignal?.throwIfAborted();
      const result = await dispatch(args, request, key, preview);
      if (preview && conflict(result)) {
        await journal?.release();
        if (hash !== undefined) throw new PreviewMismatch();
        if (consume) return confirmation();
        if (reauthorize) await reauthorize();
        request.abortSignal?.throwIfAborted();
        const updated = await inspectAction(options, args, request);
        request.abortSignal?.throwIfAborted();
        return confirmation(updated.preview);
      }
      const outcome = { status: 'completed' as const, result };
      if (options.reply) Object.defineProperty(outcome, renderReceipt, { value: () => reply(result) });
      const projectResult = options.toModelOutput;
      if (projectResult) Object.defineProperty(outcome, project, { value: () => projectResult(result) });
      return outcome;
    },
    io,
    // Detach a schema's reusable output before any asynchronous approval or grant check.
    value => (options.preview ? jsonSnapshot(value) : structuredClone(value)),
  );
  const execute = tracked((call, ctx) =>
    tool.execute(call, { ctx, id: call.id, reauthorize: toolOutcomes.get(call)?.reauthorize }),
  );
  const action = {
    ...tool,
    operationKind: ToolKind.Action as const,
    ...(io === 'input' && { hasPreview: !!options.preview }),
    async execute(call: ToolCall, ctx: unknown) {
      const input = agentInput(call);
      const journal = writeBoundary.get(call);
      const observer = toolOutcomes.get(call);
      // A catalog can still refuse the operation after a durable claim.
      // Only the actual handler boundary makes the outcome uncertain.
      let started = false;
      const context = observer
        ? {
            ...(ctx as object),
            [actionStart](key?: string) {
              started = true;
              (ctx as DispatchObserver | undefined)?.[actionStart]?.(key);
            },
            [boundary]: journal,
          }
        : ctx;
      const result = await execute(call, context).catch(async error => {
        observer?.end('failed', started ? unknownAction : unexecutedAction);
        if (!started) await journal?.release();
        throw error;
      });
      if (result?.status === 'completed') await journal?.complete();
      const confirmation = result && waiting.get(result);
      if ((observer?.interrupts || journal) && input !== undefined && confirmation) {
        throw new Pause(name, encode(input), encode(call.args), confirmation);
      }
      return result;
    },
  };
  if (io === 'input' && options.preview)
    previewers.set(action, async (call, ctx) => {
      const args = parsedArguments<ArgumentsOf<S>>(call, schema);
      if (!args || !options.preview) throw new TypeError('Expected a validated action with a preview');
      const inspection = await inspectAction(options, args.data, executionContext(ctx, call.id));
      if (!inspection.preview) throw new TypeError('Missing preview');
      const { revision: _, ...preview } = inspection.preview;
      return { preview, hash: await previewHash(name, args.data, inspection) };
    });
  if (options.reconcile) reconcilers.set(action, options.reconcile);
  resumable.set(action, async (command, request, claim, start) => {
    const parsed = await parseArguments(schema, JSON.parse(command.input));
    request.abortSignal?.throwIfAborted();
    if (!parsed.success || approvalKey(parsed.data) !== approvalKey(JSON.parse(command.args))) return false;
    const args = structuredClone(parsed.data);
    const { preview } = await inspectAction(options, args, request);
    if (!preview) return false;
    const previous = command.preview;
    if (previous.summary !== command.summary) return false;
    if (approvalKey(previous) !== approvalKey(preview)) throw new RenewApproval(preview);
    await claim();
    if (request.abortSignal?.aborted || Date.now() >= command.expiresAt) return false;
    if (!available(options.enabled, request.context)) return false;
    start();
    const result = await dispatch(args, request, command.interruptId, preview);
    if (conflict(result)) {
      // A definitive zero-write response releases the claim even if refresh fails.
      let refreshed: ToolPreview | undefined;
      try {
        request.abortSignal?.throwIfAborted();
        refreshed = (await inspectAction(options, args, request)).preview;
      } catch {
        return false;
      }
      if (!refreshed) return false;
      throw new RenewApproval(refreshed);
    }
    return reply(result);
  });
  return action;
}

export function defineProposal<S extends ToolInput, Name extends string>(
  name: Name,
  description: string,
  schema: S,
  io: SchemaView,
) {
  const tool = defineTerminalTool(
    name,
    description,
    schema,
    args => ({
      status: 'proposed' as const,
      proposal: { name, args },
    }),
    io,
  );
  return { ...tool, operationKind: ToolKind.Proposal as const, execute: tracked(tool.execute) };
}
