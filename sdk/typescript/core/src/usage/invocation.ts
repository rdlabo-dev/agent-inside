import minToolOutputBytes from '../context/min-output.js';
import policy from '../loop/policy.js';

export function stepLimit(maxSteps: number = policy.defaultSteps) {
  if (!Number.isInteger(maxSteps) || maxSteps < 0 || maxSteps > policy.maxSteps)
    throw new RangeError('Invalid invocation limit: maxSteps');
  return maxSteps;
}

/** Ceilings for a single run. An in-flight call can cross the admission threshold. */
export interface InvocationLimits {
  /** Maximum independent lookups per model step. Defaults to one. */
  readonly maxParallelReads?: number;
  readonly maxSteps?: number;
  readonly maxToolOutputBytes?: number;
  readonly maxRetries?: number;
  readonly maxOutputTokens?: number;
  readonly timeoutMs?: number;
}

const minima = {
  maxParallelReads: 1,
  maxSteps: 0,
  maxToolOutputBytes: minToolOutputBytes,
  maxRetries: 0,
  maxOutputTokens: 1,
  timeoutMs: 1,
} as const;
const keys = Object.keys(minima) as (keyof InvocationLimits)[];

// A misplaced ceiling must never silently allow a billable call.
export type NoTopLevelLimits = { [K in keyof InvocationLimits]?: never };
export function checkLimitPlacement(options: object) {
  for (const key of keys) if (key in options) throw new TypeError('Use limits.' + key);
}

export function validateLimits(limits?: InvocationLimits): InvocationLimits | undefined {
  if (limits === undefined) return;
  if (!limits || typeof limits !== 'object' || Array.isArray(limits)) throw new TypeError('Expected a limits object');
  for (const key of Object.keys(limits)) {
    if (!Object.hasOwn(minima, key)) throw new TypeError('Unknown invocation limit: ' + key);
  }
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
