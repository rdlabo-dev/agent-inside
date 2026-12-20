import { isNonArrayObject } from './json.js';
import type { InterruptDecision } from '../types/approval.js';

export function decision(input: unknown): InterruptDecision {
  if (
    !isNonArrayObject(input) ||
    Reflect.ownKeys(input).length !== 2 ||
    !Object.hasOwn(input, 'approved') ||
    !Object.hasOwn(input, 'interruptId')
  )
    throw new TypeError('Expected only interruptId and approved');
  const { interruptId, approved } = input;
  if (typeof interruptId !== 'string' || !interruptId.trim() || typeof approved !== 'boolean')
    throw new TypeError('Invalid interrupt decision');
  return { interruptId, approved };
}
