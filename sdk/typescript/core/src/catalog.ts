import { handlers } from './handlers.js';
import type { Read, Action, Tools, ModelTool } from './types.js';

export function indexTools<C>(tools: Tools<C>) {
  const catalog = new Map<string, ModelTool & { tool: Read<C> | Action<C> }>();
  const actions = new Map<string, Action<C>>();
  for (const [name, tool] of Object.entries(tools)) {
    let description = tool.description;
    if (handlers in tool) {
      actions.set(name, tool);
      description = 'Request a change requiring approval: ' + description;
    }
    catalog.set(name, { tool, description, inputSchema: tool.inputSchema, outputSchema: tool.outputSchema });
  }

  // Keep estimates after the registered tools. They never expose the write's output schema.
  for (const [name, tool] of actions) {
    if (!tool[handlers].inChat) continue;
    const alias = 'preview_' + name;
    if (catalog.has(alias)) throw new TypeError('Duplicate tool name');
    catalog.set(alias, {
      tool,
      description: `Estimate only, without changing anything: ${tool.description}; returns summary, changes and optional warnings`,
      inputSchema: tool.inputSchema,
      outputSchema: null,
    });
  }
  return { catalog, actions };
}
