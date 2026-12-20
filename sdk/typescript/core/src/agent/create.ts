import { directAssistant, isDirect } from './direct.js';
import { assembleAgent, type AgentOf } from './assemble.js';
import type { Provider } from './structured.js';
import { checkKeys, type ExactKeys } from '../utils/options.js';
import type { ModelFacts } from '../types/runtime.js';
import type { ToolOperation } from '../tools/registry.js';
export type { Provider };
/** Direct model and named tools shared across runs. */
export type AgentOptions<C extends object = object, N extends string = string> = {
  model: Provider & ModelFacts;
} & (object extends C ? { tools?: Record<N, ToolOperation<C>> } : { tools: Record<N, ToolOperation<C>> });
type AnyDefinition = AgentOptions | AgentOptions<never>;
/**
 * Connect a model to optional tools once, then reuse the agent with each caller's context.
 * @param input - The model and the named tools available to the agent.
 * @since 0.1.0
 */
export function createAgent<const O extends { model: AgentOptions['model']; tools?: object }>(
  input: O &
    (object extends O['tools'] ? unknown : O extends AnyDefinition ? unknown : never) &
    ExactKeys<O, { model: unknown; tools?: unknown }>,
): AgentOf<O> {
  checkKeys(input, ['model', 'tools'], 'agent (model, tools)');
  const { model, tools } = input;

  return assembleAgent<O>(tools, entries => {
    if (!isDirect({ provider: model }))
      throw new TypeError(
        'Expected a direct model. Import createAgent from @agent-inside/core/ai-sdk for AI SDK models.',
      );
    return directAssistant({ provider: model, tools: entries, modelInputBytes: model.modelInputBytes });
  });
}
