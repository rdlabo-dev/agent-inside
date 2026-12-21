import { available, type Availability } from './contract.js';

export const availability = Symbol('tool availability');
export function availabilityOf(entry: object) {
  return (entry as { [availability]?: Availability })[availability];
}

// Capture definitions once, never a caller or the result of a predicate.
export function indexTools(catalog: readonly { name: string; title?: string }[], hosted: object = {}) {
  const tools = new Map(catalog.map(tool => [tool.name, tool]));
  const names = [...tools.keys(), ...Object.keys(hosted)].sort();
  return {
    tools,
    availableTools: (context?: unknown) =>
      names.filter(name => {
        const tool = tools.get(name);
        return !tool || available(availabilityOf(tool), context);
      }),
  };
}
