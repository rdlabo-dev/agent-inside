import { managedRuntime } from '../providers/ai-sdk/managed.js';
import type { SdkSettings, SdkOptions, Models } from '../providers/ai-sdk/agent.js';
import type { Agent } from '../types/agent.js';
import { directRuntime, isDirect } from './direct.js';
import { bindAgent } from './conversation.js';
import type { ExecutionConfig, ThreadStorage } from '../conversation/thread-store.js';
import type { Provider } from './structured.js';
import { checkKeys, type ExactKeys } from '../utils/options.js';
import type { ModelFacts } from '../types/runtime.js';
import type { actionDefinition, ToolOperation, ToolServices } from '../tools/registry.js';
export type { Provider };

type NamedCatalog = Record<string, object>;
type PortableEntry<T extends NamedCatalog> = Extract<T[keyof T], ToolOperation<never>>;
type Services<T extends NamedCatalog> = [PortableEntry<T>] extends [never]
  ? object
  : ToolServices<Record<string, PortableEntry<T>>>;

type Entries<O> = O extends { tools: infer T extends NamedCatalog } ? T : Record<never, never>;
type ThreadContext<O> = Services<Entries<O>>;
type Action = { readonly [actionDefinition]: true };
type HasAction<T extends NamedCatalog> = keyof T extends never
  ? false
  : ToolOperation<Services<T>> extends T[keyof T]
    ? true
    : [Extract<T[keyof T], Action>] extends [never]
      ? false
      : true;
type StorageFor<O> = O & (HasAction<Entries<Required<O>>> extends false ? { version?: undefined } : unknown);
type StorageMode<O> = O extends ExecutionConfig ? { readonly version: string } : undefined;
/** Infer required services and approval capabilities from the agent options. */
export type AgentOf<O> = Agent<ThreadContext<O>, StorageMode<O>>;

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
type Connection = Options & {
  model: AgentOptions['model'];
  tools?: object;
  decide?: SdkSettings['decide'];
};
type Catalog<C extends object> = { tools?: Record<string, ToolOperation<C>> };
type SupportedTools = Catalog<object> | Catalog<never> | SdkOptions | SdkOptions<never>;

/**
 * Connect a model to optional tools once, then reuse the agent with each caller's context.
 * @param input - The model, tools and optional conversation storage. Supply a storage version for approvals.
 * @since 0.1.0
 */
export function createAgent<const O extends Connection>(
  input: O &
    (object extends O['tools'] ? unknown : O extends SupportedTools ? unknown : never) &
    StorageFor<O> &
    ExactKeys<O, AgentOptions> &
    ExactKeys<Exclude<O, SdkSettings>, DirectOptions & Options> &
    (O['model'] extends Models ? { model: ExactKeys<O['model'], Models> } : unknown),
): Agent<ThreadContext<O>, StorageMode<O>>;
export function createAgent(input: AgentOptions & Pick<SdkSettings, 'media' | 'reviewMedia'>): unknown {
  const { model, tools } = input;
  if (model && (typeof model === 'object' || typeof model === 'function') && 'modelInputBytes' in model)
    throw new TypeError('Set modelInputBytes on createAgent options');
  const direct = isDirect(model);
  const keys = ['model', 'tools', 'storage', 'version', 'ttlMs', 'decide', 'modelInputBytes'];
  checkKeys(input, direct ? keys : [...keys, 'media', 'reviewMedia'], direct ? 'agent' : 'AI SDK agent');
  const { decide, modelInputBytes } = input;
  const runtime = direct
    ? directRuntime({ model, tools, decide, modelInputBytes })
    : managedRuntime({ model, tools, decide, modelInputBytes, media: input.media, reviewMedia: input.reviewMedia });
  return bindAgent(runtime, input);
}
