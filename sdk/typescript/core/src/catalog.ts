import { loadTurn } from '#turn';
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
  outputSchema: () => unknown;
};

export function indexTools<C>(tools: Tools<C>) {
  const catalog = new Map<string, ModelTool & { tool: Read<C> | Action<C> }>();
  const actions = new Map<string, Action<C>>();
  const registered = new Map(Object.entries(tools));
  const facts = [...registered].map(([name, tool]) => {
    if (handlers in tool) actions.set(name, tool);
    return { name, description: tool.description, estimate: actions.get(name)?.[handlers].inChat };
  });
  const entries = loadTurn().catalog(JSON.stringify(facts));
  if (!entries) throw new TypeError('Duplicate tool name');
  for (const { name, source, description, outputSchema } of JSON.parse(entries)) {
    const tool = registered.get(source)!;
    catalog.set(name, {
      tool,
      description,
      inputSchema: tool.inputSchema,
      outputSchema: () => outputSchema ?? tool.outputSchema.toJSONSchema(),
    });
  }
  return { catalog, actions };
}
