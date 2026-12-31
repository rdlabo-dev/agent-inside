import { calculator } from '#calculator';
import type { UnitConversionOptions } from './types.js';

const names = ['length', 'mass', 'volume', 'duration', 'energy'] as const;
const supported = new Set<string>(names);

/** Convert a named quantity exactly for one reading or an explicit request for each. Omit dimensions to enable all five. */
export function unitConversion(options: UnitConversionOptions<typeof names> = {}) {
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
  return calculator('unit-conversion', (engine, description) => {
    const dimension = engine.dimension(description);
    return dimension !== undefined && allowed.has(dimension);
  });
}
