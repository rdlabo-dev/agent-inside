import type { MeasurementOptions } from './types.js';

export const names = ['length', 'mass', 'volume', 'duration', 'energy'] as const;
const supported = new Set<string>(names);

export function dimensions(options: MeasurementOptions) {
  if (
    !options ||
    typeof options !== 'object' ||
    Array.isArray(options) ||
    Object.keys(options).some(key => key !== 'dimensions')
  )
    throw new TypeError('Expected an options object with optional dimensions');
  const { dimensions } = options;
  if (dimensions === undefined) return;
  if (!Array.isArray(dimensions) || !dimensions.length) throw new TypeError('Expected a nonempty dimensions array');
  const allowed = new Set<string>(dimensions);
  if (allowed.size !== dimensions.length || [...allowed].some(name => !supported.has(name)))
    throw new TypeError('Expected unique supported dimensions');
  return [...allowed];
}
