import { available, type Availability } from './contract.js';

export const availability = Symbol('tool availability');
export function availabilityOf(entry: object) {
  return (entry as { [availability]?: Availability })[availability];
}

// Capture definitions once, never a caller or the result of a predicate.
export function toolAvailability(catalog: readonly { name: string }[], hosted: object = {}) {
  const checks = new Map(catalog.map(tool => [tool.name, availabilityOf(tool)]));
  const names = [...checks.keys(), ...Object.keys(hosted)].sort();
  return (context?: unknown) => names.filter(name => available(checks.get(name), context));
}
