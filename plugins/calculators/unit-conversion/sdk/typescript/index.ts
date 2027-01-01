import type { AgentPlugin } from '@agent-inside/core';
import { calculator } from './_runtime/host.js';
import type { UnitConversionOptions } from './types.js';

const names = ['length', 'mass', 'volume', 'duration', 'energy'] as const;
const supported = new Set<string>(names);

/** Add exact conversions to the next model request. Omit dimensions to enable all five. */
export function unitConversion(options: UnitConversionOptions<typeof names> = {}): AgentPlugin {
  if (
    !options ||
    typeof options !== 'object' ||
    Array.isArray(options) ||
    Object.keys(options).some(key => key !== 'dimensions')
  )
    throw new TypeError('Expected unitConversion({ dimensions })');
  const { dimensions } = options;
  if (dimensions === undefined) return calculator('unit-conversion');
  if (!Array.isArray(dimensions) || !dimensions.length) throw new TypeError('Expected a nonempty dimensions array');
  const allowed = new Set<string>(dimensions);
  if (allowed.size !== dimensions.length || [...allowed].some(name => !supported.has(name)))
    throw new TypeError('Expected unique supported dimensions');
  return calculator('unit-conversion', [...allowed]);
}
