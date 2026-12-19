import { policy, policyText } from '../wasm.js';
import { snapshot } from '../context/conversation.js';
import { encode } from '../utils/json.js';
import type { ModelSchema } from '../schema.js';

import {
  checkLimitPlacement,
  type NoTopLevelLimits,
  validateLimits,
  type InvocationLimits,
} from '../usage/invocation.js';
import { outputContract, type OutputContract } from '../loop/output.js';
import { checkKeys } from '../utils/options.js';

type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

interface OwnerOptions {
  /** Stable owner partition. Always set this from authentication on a shared server. */
  scope?: readonly string[];
}
const runKeys = [
  'ephemeral',
  'context',
  'signal',
  'instructions',
  'onEvent',
  'limits',
  'output',
  'limitTokens',
  'scope',
  'threadId',
  'prior',
] as const;
/** Owner scope for starting or reopening a thread. Derive it from the authenticated caller. */
export type ThreadOptions = OwnerOptions & { id?: string | undefined };
type Context<C> = C | (() => C | null | Promise<C | null>);
export type ExecutionOptions<C extends object = object> = NoTopLevelLimits & {
  /** Stop starting model calls once this run reaches the supplied token count. */
  limitTokens?: number;
  instructions?: string;
  /** Observe events from this turn as they occur. */
  onEvent?: import('../types/events.js').Observer;
  limits?: InvocationLimits;
  ephemeral?: Readonly<Record<string, JsonValue>>;
  output?: ModelSchema;
  signal?: AbortSignal;
} & (object extends C ? { context?: Context<C> } : { context: Context<C> });
/** Settings for one turn on a thread that already holds its ID and owner scope. */
export type ThreadRunOptions<C extends object = object> = ExecutionOptions<C> & {
  output?: never;
  scope?: never;
};
/** Settings for one turn without stored history. */
export type RunOptions<C extends object = object> = ExecutionOptions<C> &
  OwnerOptions & {
    output?: never;
    /** Authorized [user, assistant] pairs in chronological order, used only during this turn. */
    prior?: readonly (readonly [string, string])[];
  };
/** HTTP requests can start a new thread, continue one by ID or opt out of persistence. */
export type HttpOptions<C extends object = object> = Omit<RunOptions<C>, 'prior'> & {
  /** Omit for a new chat. Use null for a run without history. Unknown IDs never start a replacement conversation. */
  threadId?: string | null | undefined;
};
export function priorDialogue(prior: RunOptions['prior']) {
  if (prior === undefined) return;
  if (!Array.isArray(prior)) throw new TypeError('Expected prior dialogue pairs');
  const messages: string[] = [];
  for (const pair of prior) {
    if (!Array.isArray(pair) || pair.length !== 2) throw new TypeError('Expected a user and assistant pair');
    const [user, assistant] = pair;
    if (typeof user !== 'string' || typeof assistant !== 'string') throw new TypeError('Expected text dialogue');
    messages.push(user, assistant);
  }
  if (messages.length) return snapshot({ messages });
}

function temporary(value: ExecutionOptions['ephemeral']) {
  if (value === undefined) return;
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new TypeError('Expected an ephemeral JSON object');
  const core = policy(encode(value));
  const content = policyText(core, core.temporary());
  if (!content) throw new RangeError('Ephemeral data exceeds 16 KiB');
  return { role: 'user' as const, content };
}
export interface ResolvedRequest {
  limitTokens?: number;
  ephemeral?: ReturnType<typeof temporary>;
  limits?: InvocationLimits;
  output?: OutputContract;
  context?: object;
  refresh?: () => Promise<object | null>;
  activeNames?: readonly string[];
  instructions?: string;
  onEvent?: import('../types/events.js').Observer;
  signal?: AbortSignal;
}

export function owner(options: OwnerOptions) {
  if (!('scope' in options)) return undefined;
  const value = options.scope;
  if (!Array.isArray(value) || !value.length) throw new TypeError('Expected a nonempty thread scope');
  const scope: string[] = [...value];
  for (const part of scope)
    if (typeof part !== 'string' || !part.trim()) throw new TypeError('Invalid thread scope component');
  return scope;
}

function checkContext(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new TypeError('Expected a private request context');
}

export function resolve(session: ExecutionOptions): ResolvedRequest {
  checkLimitPlacement(session);
  checkKeys(session, runKeys, 'run');
  const { context, signal, instructions, onEvent } = session;
  if (instructions !== undefined && typeof instructions !== 'string') throw new TypeError('Expected instructions text');
  if (onEvent !== undefined && typeof onEvent !== 'function') throw new TypeError('Expected an event observer');
  const refresh =
    typeof context === 'function'
      ? async () => {
          const value = await context();
          if (value !== null) checkContext(value);
          return value;
        }
      : undefined;
  if ('context' in session && !refresh) checkContext(context);

  const { limitTokens } = session;
  if (limitTokens !== undefined && (!Number.isSafeInteger(limitTokens) || limitTokens < 0))
    throw new RangeError('Invalid limitTokens');
  const limits = validateLimits(session.limits);
  const timeout = limits?.timeoutMs === undefined ? undefined : AbortSignal.timeout(limits.timeoutMs);
  const output = session.output;
  return {
    context: refresh ? undefined : context,
    refresh,
    ephemeral: temporary(session.ephemeral),
    signal: timeout && signal ? AbortSignal.any([signal, timeout]) : (timeout ?? signal),
    limitTokens,
    instructions,
    onEvent,
    limits,
    output: output === undefined ? undefined : outputContract(output),
  };
}
