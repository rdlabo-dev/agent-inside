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

export interface ThreadExecution extends ResolvedRequest {
  media?: MediaInput & { tiers: import('./provider.js').Tier[] };
  observation: Observation;
  signal: AbortSignal;
}
export interface ConversationResult extends TurnAccounting {
  maxStepsReached?: boolean;
  /** Stable machine-readable failure; check before displaying `reply`. */
  errorCode?: AgentErrorCode;
  /** The reply text — on failure a fallback, not a generated answer. */
  reply: string;
  /** The conversation state to persist for the next turn. */
  state: Conversation;
}

export interface Runtime {
  supportsMaxOutputTokens?: boolean;
  mediaTiers?(media: MediaInput): Promise<import('./provider.js').Tier[]>;
  catalog: readonly { name: string; title?: string }[];
  availableTools(context?: object): string[];
  run(message: string, execution: ThreadExecution, state?: Conversation): Promise<ConversationResult>;
}

export interface MediaRule {
  readonly mediaTypes: readonly string[];
  readonly maxBytes: number;
}
