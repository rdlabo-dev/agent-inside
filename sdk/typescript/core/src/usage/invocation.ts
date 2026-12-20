import minToolOutputBytes from '../context/min-output.js';
import policy from '../loop/policy.js';
import { checkKeys } from '../utils/options.js';

export function stepLimit(maxSteps: number = policy.defaultSteps) {
  if (!Number.isInteger(maxSteps) || maxSteps < 0 || maxSteps > policy.maxSteps)
    throw new RangeError('Invalid invocation limit: maxSteps');
  return maxSteps;
}

/** Ceilings for a single run. An in-flight call can cross the admission threshold. */
export interface InvocationLimits {
  /** Maximum independent lookups per model step. Defaults to one. */
  readonly maxParallelReads?: number;
  /** Stop starting inference at this token count. An in-flight response can exceed it. */
  readonly tokenBudget?: number;
  readonly maxSteps?: number;
  readonly maxToolOutputBytes?: number;
  readonly maxRetries?: number;
  readonly maxOutputTokens?: number;
  readonly timeoutMs?: number;
}

const minima = {
  maxParallelReads: 1,
  maxSteps: 0,
  tokenBudget: 0,
  maxToolOutputBytes: minToolOutputBytes,
  maxRetries: 0,
  maxOutputTokens: 1,
  timeoutMs: 1,
} as const;
const keys = Object.keys(minima) as (keyof InvocationLimits)[];

// A misplaced ceiling must never silently allow a billable call.
export type NoTopLevelLimits = { [K in keyof InvocationLimits]?: never };
export function checkLimitPlacement(options: object) {
  if ('limitTokens' in options) throw new TypeError('Use limits.tokenBudget instead of limitTokens');
  for (const key of keys) if (key in options) throw new TypeError('Use limits.' + key);
}

export function validateLimits(limits?: InvocationLimits): InvocationLimits | undefined {
  if (limits === undefined) return;
  checkKeys(limits, keys, 'invocation limit');
  const snapshot: Partial<Record<keyof InvocationLimits, number>> = {};
  for (const key of keys) {
    const value = limits[key];
    if (value === undefined) continue;
    if (key === 'maxSteps') stepLimit(value);
    else if (!Number.isSafeInteger(value) || value < minima[key] || (key === 'timeoutMs' && value > 2_147_483_647))
      throw new RangeError('Invalid invocation limit: ' + key);
    snapshot[key] = value;
  }
  return Object.freeze(snapshot);
}
