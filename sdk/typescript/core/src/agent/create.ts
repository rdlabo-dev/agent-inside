import { decision, sdkRuntime, type SdkSettings, type SdkOptions, type Models } from '../providers/ai-sdk/agent.js';
import type { Agent } from '../types/agent.js';
import { directAssistant, isDirect } from './direct.js';
import { assembleAgent, type ThreadContext, type StorageMode, type StorageFor } from './assemble.js';
import type { ThreadStorage } from '../conversation/thread-store.js';
import type { Provider } from './structured.js';
import { checkKeys, type ExactKeys } from '../utils/options.js';
import type { ModelFacts } from '../types/runtime.js';
import type { ToolOperation } from '../tools/registry.js';
export type { Provider };
type PortableOptions<C extends object> = { model: AgentOptions['model']; tools?: Record<string, ToolOperation<C>> };
type Options = ThreadStorage & ModelFacts;
/** Direct model and named tools shared across runs. */
type DirectOptions<C extends object = object, N extends string = string> = {
  model: Provider;
  /** Override the provider's default classification and review connection. */
  decide?: SdkSettings['decide'];
} & (object extends C ? { tools?: Record<N, ToolOperation<C>> } : { tools: Record<N, ToolOperation<C>> });
/** Configure an AI SDK model or a direct transport with the same application tools. */
export type AgentOptions<C extends object = object, N extends string = string> = (
  DirectOptions<C, N> | SdkOptions<C, N>
) &
  Options;
/**
 * Connect a model to optional tools once, then reuse the agent with each caller's context.
 * @param input - The model, tools and optional conversation storage. Supply a storage version for approvals.
 * @since 0.1.0
 */
export function createAgent<
  const O extends Options & { model: AgentOptions['model']; tools?: object; decide?: SdkSettings['decide'] },
>(
  input: O &
    (object extends O['tools']
      ? unknown
      : O extends PortableOptions<object> | PortableOptions<never>
        ? unknown
        : never) &
    StorageFor<O> &
    ExactKeys<O, DirectOptions & Options> &
    (O['model'] extends Models ? { model: ExactKeys<O['model'], Models> } : unknown),
): Agent<ThreadContext<O>, StorageMode<O>>;
/** Connect an AI SDK model or three tiers. Omit decide to use the routine model for judgments. */
export function createAgent<const O extends Options & SdkSettings & { tools?: object }>(
  input: O &
    (object extends O['tools'] ? unknown : O extends SdkOptions | SdkOptions<never> ? unknown : never) &
    StorageFor<O> &
    ExactKeys<O, SdkOptions & Options> &
    (O['model'] extends Models ? { model: ExactKeys<O['model'], Models> } : unknown),
): Agent<ThreadContext<O>, StorageMode<O>>;
// Preserve forwarding through a library that accepts either connection.
export function createAgent<const O extends AgentOptions | AgentOptions<never>>(
  input: O &
    ExactKeys<O, AgentOptions> &
    StorageFor<O> &
    ExactKeys<Exclude<O, SdkSettings>, DirectOptions & Options> &
    (AgentOptions['model'] extends O['model'] ? unknown : never),
): Agent<ThreadContext<O>, StorageMode<O>>;
export function createAgent(input: AgentOptions): unknown {
  const { model, tools } = input;
  const entries = tools as Record<string, ToolOperation<object>> | undefined;
  if (model && (typeof model === 'object' || typeof model === 'function') && 'modelInputBytes' in model)
    throw new TypeError('Set modelInputBytes on createAgent options');
  if (isDirect(model)) {
    checkKeys(input, ['model', 'tools', 'storage', 'version', 'ttlMs', 'decide', 'modelInputBytes'], 'agent');
    const override =
      input.decide === undefined
        ? undefined
        : { decide: decision(input.decide), automatic: typeof input.decide !== 'function' };
    return assembleAgent(directAssistant(model, entries, override, input.modelInputBytes), input);
  }
  return assembleAgent(sdkRuntime(input as SdkSettings, entries), input);
}
