import { jsonSchema } from './schema.js';
import { loadTurn } from '#turn';
import { handlers } from './handlers.js';
import type { Read, Action, Tools, ModelTool } from './types.js';

export function indexTools<C>(tools: Tools<C>, direct: boolean) {
  const catalog = new Map<string, ModelTool & { tool: Read<C> | Action<C> }>();
  const actions = new Map<string, Action<C>>();
  const registered = new Map(Object.entries(tools));
  const ids = new Set<string>();
  const facts = [...registered].map(([name, tool]) => {
    if (tool.id !== undefined) {
      if (ids.has(tool.id)) throw new TypeError('Duplicate tool id: ' + tool.id);
      ids.add(tool.id);
    }
    if (handlers in tool) {
      if (!tool[handlers].recoverable) throw new TypeError('Actions need receipt lookup');
      actions.set(name, tool);
    }
    return { name, description: direct ? undefined : tool.description, estimate: actions.get(name)?.[handlers].inChat };
  });
  const Turn = loadTurn();
  const entries = (direct ? Turn.direct_catalog : Turn.catalog)(JSON.stringify(facts));
  if (!entries) throw new TypeError('Duplicate tool name');
  for (const { name, source, description = '', outputSchema } of JSON.parse(entries)) {
    const tool = registered.get(source)!;
    catalog.set(name, {
      tool,
      read: !actions.has(source),
      description,
      inputSchema: tool.inputSchema,
      outputSchema: () => outputSchema ?? jsonSchema(tool.outputSchema, 'output'),
    });
  }
  return { catalog, actions };
}
