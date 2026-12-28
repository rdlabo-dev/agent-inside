import { jsonSchema } from './schema.js';
import { loadTurn } from '#turn';
import { handlers } from './handlers.js';
import type { Read, Action, Tools, ModelTool } from './types.js';

function isAction<C>(tool: Read<C> | Action<C>): tool is Action<C> {
  return 'prepare' in tool[handlers];
}

export function indexTools<C>(tools: Tools<C>) {
  const catalog = new Map<string, ModelTool & { tool: Read<C> | Action<C> }>();
  const actions = new Map<string, Action<C>>();
  const registered = new Map(Object.entries(tools));
  const ids = new Set<string>();
  const facts = [...registered].map(([name, tool]) => {
    if (tool.id !== undefined) {
      if (ids.has(tool.id)) throw new TypeError('Duplicate tool id: ' + tool.id);
      ids.add(tool.id);
    }
    if (isAction(tool)) actions.set(name, tool);
    return { name, description: tool.description, action: actions.has(name) };
  });
  const Turn = loadTurn();
  const entries = Turn.catalog(JSON.stringify(facts));
  if (!entries) throw new TypeError('Duplicate tool name');
  for (const { name, description } of JSON.parse(entries)) {
    const tool = registered.get(name)!;
    const read = !actions.has(name);
    let model: ModelTool['model'];
    catalog.set(name, {
      tool,
      label: tool.description?.trim() || undefined,
      inputSchema: tool.inputSchema,
      get model() {
        return (model ??= {
          type: 'function',
          name,
          description: read
            ? Turn.describe(description, JSON.stringify(jsonSchema(tool.outputSchema, 'output')))
            : description,
          inputSchema: jsonSchema(tool.inputSchema, 'input') as ModelTool['model']['inputSchema'],
        });
      },
    });
  }
  return { catalog, actions };
}
