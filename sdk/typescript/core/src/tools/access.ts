import { available, type Availability } from './contract.js';

export const availability = Symbol('tool availability');
export function availabilityOf(entry: object) {
  return (entry as { [availability]?: Availability })[availability];
}

// Keep original identities for durable approvals. A provider may project a
// read or an action differently, but it cannot add a new grant by doing so.
export function indexTools<T extends { name: string }, H extends object>(
  catalog: readonly { name: string; title?: string }[],
  offered: readonly T[],
  hosted: Record<string, H>,
) {
  const tools = new Map(catalog.map(tool => [tool.name, tool]));
  const remote = Object.entries(hosted);
  const names = [...tools.keys(), ...Object.keys(hosted)].sort();
  const predicates = names.map(name => {
    const tool = tools.get(name);
    return tool && availabilityOf(tool);
  });
  function availableTools(context?: unknown) {
    return names.filter((_, i) => available(predicates[i], context));
  }
  function select(allowed: ReadonlySet<string>) {
    return {
      local: offered.filter(tool => allowed.has(tool.name)),
      external: Object.fromEntries(remote.filter(([name]) => allowed.has(name))),
    };
  }
  return { tools, availableTools, select };
}
