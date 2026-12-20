import type { Conversation } from '../context/conversation.js';
import type { ConversationResult } from '../transport/http.js';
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
export interface Runtime {
  supportsMaxOutputTokens?: boolean;
  mediaTiers?(media: MediaInput): Promise<import('./provider.js').Tier[]>;
  catalog: readonly { name: string; title?: string }[];
  names: readonly string[];
  run(message: string, execution: ThreadExecution, state?: Conversation): Promise<ConversationResult>;
}

export interface MediaRule {
  readonly mediaTypes: readonly string[];
  readonly maxBytes: number;
}
