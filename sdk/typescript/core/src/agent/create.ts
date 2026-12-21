import { managedRuntime } from '../providers/ai-sdk/managed.js';
import type { SdkSettings, Models } from '../providers/ai-sdk/agent.js';
import type { Agent } from '../types/agent.js';
import { directRuntime, isDirect } from './direct.js';
import { bindAgent } from './conversation.js';
import type { ExecutionConfig, ThreadStorage } from '../conversation/thread-store.js';
import type { Provider } from './structured.js';
import { checkKeys, type ExactKeys } from '../utils/options.js';
import type { ModelFacts } from '../types/runtime.js';
import type { actionDefinition, ToolOperation, Tools, ToolServices } from '../tools/registry.js';
export type { Provider };

type Entries<O> = O extends { tools: infer T extends Tools } ? T : Record<never, never>;
type ThreadContext<O> = keyof Entries<O> extends never ? object : ToolServices<Entries<O>>;
type Action = { readonly [actionDefinition]: true };
type HasAction<T extends Tools> = keyof T extends never
  ? false
  : ToolOperation<ToolServices<T>> extends T[keyof T]
    ? true
    : [Extract<T[keyof T], Action>] extends [never]
      ? false
      : true;
type StorageFor<O> = O & (HasAction<Entries<Required<O>>> extends false ? { version?: undefined } : unknown);
type StorageMode<O> = O extends ExecutionConfig ? { readonly version: string } : undefined;
/** Infer required services and approval capabilities from the agent options. */
export type AgentOf<O> = Agent<ThreadContext<O>, StorageMode<O>>;

type Options = ThreadStorage & ModelFacts;

type DirectOptions = { model: Provider; decide?: SdkSettings['decide'] };
type Catalog<C extends object, N extends string = string> = object extends C
  ? { tools?: Record<N, ToolOperation<C>> }
  : { tools: Record<N, ToolOperation<C>> };
/** Connect the same application tools to a direct transport or AI SDK model. */
export type AgentOptions<C extends object = object, N extends string = string> = Options &
  (DirectOptions | SdkSettings) &
  Catalog<C, N>;
type Connection = Options & { model: AgentOptions['model']; tools?: object; decide?: SdkSettings['decide'] };
/**
 * Connect a model to optional tools once, then reuse the agent with each caller's context.
 * @param input - The model, tools and optional conversation storage. Supply a storage version for approvals.
 * @since 0.1.0
 */
export function createAgent<const O extends Connection>(
  input: O &
    (object extends O['tools'] ? unknown : O extends { tools?: Tools } ? unknown : never) &
    StorageFor<O> &
    ExactKeys<O, AgentOptions> &
    ExactKeys<Exclude<O, SdkSettings>, DirectOptions & Options & Catalog<never>> &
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
