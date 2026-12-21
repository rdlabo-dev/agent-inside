import type { z } from 'zod';
import { handlers, type Action, type Read } from './tool.js';

export type Tools<C> = Record<string, Read<C> | Action<C>>;

// A key can be known even when the app chooses its tool at runtime.
type ProposalFor<K, Tool> = Tool extends Action<never, infer I> ? { name: K; args: z.input<I> } : never;
export type Proposal<T> = string extends keyof T
  ? { name: string; args: unknown }
  : { [K in keyof T & string]: ProposalFor<K, T[K]> }[keyof T & string];

// An open dictionary may be empty. Only a required action guarantees approval methods.
type ActionKeys<T> = {
  [K in keyof T & string]: T[K] extends Action<never> ? K : never;
}[keyof T & string];
export type HasKnownAction<T> = string extends keyof T ? false : [ActionKeys<T>] extends [never] ? false : true;

export type ModelTool = {
  description: string;
  inputSchema: z.ZodObject;
  outputSchema: z.ZodType | null;
};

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
