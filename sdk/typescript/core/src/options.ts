import type { DecisionInput, Cancellation, ModelOptions, Store } from './types.js';

export const accessKeys = ['context', 'storage'];

export function checkOptions(options: object | undefined, allowed: string[]) {
  if (!options) return;
  for (const key of Reflect.ownKeys(options)) {
    if (typeof key !== 'string' || !allowed.includes(key)) throw new TypeError('Unexpected option: ' + String(key));
  }
}

export function stepLimit(limits: ModelOptions['limits']) {
  if (limits === undefined) return;
  if (!limits || typeof limits !== 'object') throw new TypeError('Expected an object for limits');
  const proto = Object.getPrototypeOf(limits);
  if (proto !== null && proto !== Object.prototype) throw new TypeError('Expected a plain limits object');
  checkOptions(limits, ['maxSteps']);
  const { maxSteps } = limits;
  if (maxSteps !== undefined && (!Number.isInteger(maxSteps) || maxSteps < 1 || maxSteps > 255))
    throw new TypeError('Expected limits.maxSteps to be an integer from 1 to 255');
  return maxSteps;
}

export function previewOption(options?: { preview?: boolean }) {
  if (options && 'preview' in options && !Object.hasOwn(options, 'preview'))
    throw new TypeError('Inherited preview option');
  const value = options?.preview;
  if (value !== undefined && typeof value !== 'boolean') throw new TypeError('Expected boolean preview option');
  return value ?? true;
}

// Capture the submitted decision and authorized scope before any asynchronous work.
export function decisionInput<C>(
  input: DecisionInput & Cancellation & Partial<Store> & { context?: C },
  allowed: string[],
) {
  checkOptions(input, [...allowed, 'actionId', 'action', 'signal']);
  const proto = Object.getPrototypeOf(input);
  const idField = Object.getOwnPropertyDescriptor(input, 'actionId');
  const actionField = Object.getOwnPropertyDescriptor(input, 'action');
  if (
    (proto !== null && proto !== Object.prototype) ||
    !idField?.enumerable ||
    !actionField?.enumerable ||
    typeof idField.value !== 'string' ||
    typeof actionField.value !== 'string'
  )
    throw new TypeError('Expected an actionId and action decision');
  const actionId = idField.value;
  const action = actionField.value as DecisionInput['action'];
  return { actionId, action, context: input.context, signal: input.signal, storage: input.storage };
}
