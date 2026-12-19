import type { AgentErrorCode } from './errors.js';
import type { Conversation } from '../context/conversation.js';
import type { TurnAccounting } from '../types/result.js';

export interface ConversationResult extends TurnAccounting {
  maxStepsReached?: boolean;
  /** Stable machine-readable failure; check before displaying `reply`. */
  errorCode?: AgentErrorCode;
  /** The reply text — on failure a fallback, not a generated answer. */
  reply: string;
  /** The conversation state to persist for the next turn. */
  state: Conversation;
}
