import { calculator } from './host.mjs';

const supported = new Set(['length', 'mass', 'volume', 'duration', 'energy']);

export function unitConversion(options = {}) {
  if (
    !options ||
    typeof options !== 'object' ||
    Array.isArray(options) ||
    Object.keys(options).some(key => key !== 'dimensions')
  )
    throw new TypeError('Expected unitConversion({ dimensions })');
  const { dimensions } = options;
  if (dimensions === undefined) return calculator('unit-conversion@1');
  if (!Array.isArray(dimensions) || !dimensions.length) throw new TypeError('Expected a nonempty dimensions array');
  const allowed = new Set(dimensions);
  if (allowed.size !== dimensions.length || [...allowed].some(name => !supported.has(name)))
    throw new TypeError('Expected unique supported dimensions');
  return calculator('unit-conversion@1', (engine, description) => allowed.has(engine.dimension(description)));
}
