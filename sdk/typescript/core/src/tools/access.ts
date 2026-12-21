import { available, type Availability } from './contract.js';

export const availability = Symbol('tool availability');
export function availabilityOf(entry: object) {
  return (entry as { [availability]?: Availability })[availability];
}

// Keep original identities for durable approvals. A provider may project a
// read or an action differently, but it cannot add a new grant by doing so.
export function indexTools(catalog: readonly { name: string; title?: string }[]) {
  const tools = new Map(catalog.map(tool => [tool.name, tool]));
  const names = [...tools.keys()].sort();
  return {
    tools,
    availableTools: (context?: unknown) => names.filter(name => available(availabilityOf(tools.get(name)!), context)),
  };
}
