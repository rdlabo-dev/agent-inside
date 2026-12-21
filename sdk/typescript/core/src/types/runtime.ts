import type { Conversation } from '../context/conversation.js';
import type { AgentErrorCode } from './errors.js';
import type { TurnAccounting } from './result.js';
import type { MediaInput } from './input.js';
import type { ResolvedRequest } from '../agent/request.js';
import type { Observation } from '../conversation/observation.js';

export interface ModelFacts {
  /** Optional UTF-8 JSON message limits keyed by model id, excluding tool schemas. */
  modelInputBytes?: import('../context/live-history.js').ModelInputBytes;
}

export interface ThreadExecution extends Omit<ResolvedRequest, 'refresh' | 'onEvent'> {
  activeNames?: ReadonlySet<string>;
  media?: MediaInput & { tiers: import('./provider.js').Tier[] };
  observation: Observation;
  signal: AbortSignal;
}
export type TurnFailure = TurnAccounting & { errorCode: AgentErrorCode; maxStepsReached?: boolean; reply?: never };
export type ConversationResult =
  TurnFailure | (TurnAccounting & { errorCode?: never; reply: string; state: Conversation });

export interface Runtime {
  supportsMaxOutputTokens?: boolean;
  mediaTiers?(media: MediaInput): Promise<import('./provider.js').Tier[]>;
  tools: ReadonlyMap<string, { title?: string }>;
  availableTools(context?: object): string[];
  run(message: string, execution: ThreadExecution, state?: Conversation): Promise<ConversationResult>;
}

export interface MediaRule {
  readonly mediaTypes: readonly string[];
  readonly maxBytes: number;
}
