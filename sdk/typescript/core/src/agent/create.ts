import { sdkRuntime, type SdkSettings, type SdkOptions, type Models } from '../providers/ai-sdk/agent.js';
import { directAssistant, isDirect } from './direct.js';
import { assembleAgent, type AgentOf } from './assemble.js';
import type { Provider } from './structured.js';
import { checkKeys, type ExactKeys } from '../utils/options.js';
import type { ModelFacts } from '../types/runtime.js';
import type { ToolOperation } from '../tools/registry.js';
export type { Provider };
type PortableOptions<C extends object> = { model: AgentOptions['model']; tools?: Record<string, ToolOperation<C>> };
type ToolOptions<O> = O extends { tools: infer T } ? { tools: T } : object;
/** Direct model and named tools shared across runs. */
type DirectOptions<C extends object = object, N extends string = string> = {
  model: Provider & ModelFacts;
} & (object extends C ? { tools?: Record<N, ToolOperation<C>> } : { tools: Record<N, ToolOperation<C>> });
/** Configure an AI SDK model or a direct transport with the same application tools. */
export type AgentOptions<C extends object = object, N extends string = string> = DirectOptions<C, N> | SdkOptions<C, N>;
/**
 * Connect a model to optional tools once, then reuse the agent with each caller's context.
 * @param input - The model and the named tools available to the agent.
 * @since 0.1.0
 */
export function createAgent<const O extends { model: AgentOptions['model']; tools?: object; decide?: never }>(
  input: O &
    (object extends O['tools']
      ? unknown
      : O extends PortableOptions<object> | PortableOptions<never>
        ? unknown
        : never) &
    ExactKeys<O, DirectOptions> &
    (O['model'] extends Models ? { model: ExactKeys<O['model'], Models> } : unknown),
): AgentOf<ToolOptions<O>>;
/** Connect an AI SDK model or three tiers. Omit decide to use the routine model for judgments. */
export function createAgent<const O extends SdkSettings & { tools?: object }>(
  input: O &
    (object extends O['tools'] ? unknown : O extends SdkOptions | SdkOptions<never> ? unknown : never) &
    ExactKeys<O, SdkOptions> &
    (O['model'] extends Models ? { model: ExactKeys<O['model'], Models> } : unknown),
): AgentOf<ToolOptions<O>>;
// Preserve forwarding through a library that accepts either connection.
export function createAgent<const O extends AgentOptions | AgentOptions<never>>(
  input: O &
    ExactKeys<O, AgentOptions> &
    ExactKeys<Exclude<O, SdkSettings>, DirectOptions> &
    (AgentOptions['model'] extends O['model'] ? unknown : never),
): AgentOf<ToolOptions<O>>;
export function createAgent(input: AgentOptions) {
  const { model, tools } = input;
  if (isDirect({ provider: model })) {
    checkKeys(input, ['model', 'tools'], 'agent (model, tools)');
    const provider = model as DirectOptions['model'];
    return assembleAgent(tools, entries =>
      directAssistant({ provider, tools: entries, modelInputBytes: provider.modelInputBytes }),
    );
  }
  return assembleAgent(tools, entries => sdkRuntime(input as SdkSettings, entries));
}
