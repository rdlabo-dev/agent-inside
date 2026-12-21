import { sdkRuntime, type SdkSettings, type SdkOptions, type Models } from '../providers/ai-sdk/agent.js';
import { directAssistant, isDirect } from './direct.js';
import { assembleAgent, type AgentOf, type CheckStorage, type StorageSettings } from './assemble.js';
import type { Provider } from './structured.js';
import { checkKeys, type ExactKeys } from '../utils/options.js';
import type { ModelFacts } from '../types/runtime.js';
import type { ToolOperation } from '../tools/registry.js';
export type { Provider };
type PortableOptions<C extends object> = { model: AgentOptions['model']; tools?: Record<string, ToolOperation<C>> };
type WithStorage = { storage?: StorageSettings };
// Keep provider and store implementations out of downstream declarations.
type AgentShape<O> = (O extends { tools: infer T } ? { tools: T } : object) &
  (O extends { storage: infer S }
    ? { storage: { [K in keyof S as K extends 'version' | 'checkpoints' ? K : never]: S[K] } }
    : object);
/** Direct model and named tools shared across runs. */
type DirectOptions<C extends object = object, N extends string = string> = {
  model: Provider & ModelFacts;
} & (object extends C ? { tools?: Record<N, ToolOperation<C>> } : { tools: Record<N, ToolOperation<C>> });
/** Configure an AI SDK model or a direct transport with the same application tools. */
export type AgentOptions<
  C extends object = object,
  N extends string = string,
  S extends StorageSettings | undefined = undefined,
> = (DirectOptions<C, N> | SdkOptions<C, N>) & (S extends undefined ? object : { storage: S });
/**
 * Connect a model to optional tools once, then reuse the agent with each caller's context.
 * @param input - The model, named tools and optional storage for conversations. Supply a version for durable actions.
 * @since 0.1.0
 */
export function createAgent<const O extends { model: AgentOptions['model']; tools?: object; decide?: never }>(
  input: O &
    (object extends O['tools']
      ? unknown
      : O extends PortableOptions<object> | PortableOptions<never>
        ? unknown
        : never) &
    CheckStorage<O> &
    ExactKeys<O, DirectOptions & WithStorage> &
    (O['model'] extends Models ? { model: ExactKeys<O['model'], Models> } : unknown),
): AgentOf<AgentShape<O>>;
/** Connect an AI SDK model or three tiers. Omit decide to use the routine model for judgments. */
export function createAgent<const O extends SdkSettings & { tools?: object }>(
  input: O &
    (object extends O['tools'] ? unknown : O extends SdkOptions | SdkOptions<never> ? unknown : never) &
    CheckStorage<O> &
    ExactKeys<O, SdkOptions & WithStorage> &
    (O['model'] extends Models ? { model: ExactKeys<O['model'], Models> } : unknown),
): AgentOf<AgentShape<O>>;
// Preserve forwarding through a library that accepts either connection.
export function createAgent<const O extends AgentOptions | AgentOptions<never>>(
  input: O &
    CheckStorage<O> &
    ExactKeys<O, AgentOptions & WithStorage> &
    ExactKeys<Exclude<O, SdkSettings>, DirectOptions & WithStorage> &
    (AgentOptions['model'] extends O['model'] ? unknown : never),
): AgentOf<AgentShape<O>>;
export function createAgent(input: AgentOptions & WithStorage): unknown {
  const { model, tools } = input;
  if (isDirect(model)) {
    checkKeys(input, ['model', 'tools', 'storage'], 'agent (model, tools)');
    return assembleAgent(tools, input.storage, entries => directAssistant(model, entries));
  }
  return assembleAgent(tools, input.storage, entries => sdkRuntime(input as SdkSettings, entries));
}
