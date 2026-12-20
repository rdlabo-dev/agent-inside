/** Stable machine-readable codes for assistant failures; clients translate these, not messages. */
export const AgentErrorCode = Object.freeze({
  InvalidRequest: 'invalid_request',
  Forbidden: 'forbidden',
  MethodNotAllowed: 'method_not_allowed',
  UnsupportedMediaType: 'unsupported_media_type',
  ThreadNotFound: 'thread_not_found',
  ThreadConflict: 'thread_conflict',
  Exhausted: 'exhausted',
  BudgetExceeded: 'budget_exceeded',
  RateLimited: 'rate_limited',
  Unavailable: 'unavailable',
  Cancelled: 'cancelled',
  Internal: 'internal_error',
} as const);

export type AgentErrorCode = (typeof AgentErrorCode)[keyof typeof AgentErrorCode];

const messages = {
  invalid_request: 'Invalid request.',
  forbidden: 'Access denied.',
  method_not_allowed: 'Use POST for assistant requests.',
  unsupported_media_type: 'Unsupported request or attachment media type.',
  thread_not_found: 'Thread not found.',
  thread_conflict: 'The conversation state conflicts with this request. Check its current status before continuing.',
  exhausted: 'Could not complete this request. Please clarify your question.',
  budget_exceeded: 'The token budget has been exhausted.',
  rate_limited: 'Too many requests. Please try again shortly.',
  unavailable: 'Assistant unavailable.',
  cancelled: 'Request cancelled.',
  internal_error: 'Assistant request failed.',
} satisfies Record<AgentErrorCode, string>;

/** Return the default display message for an agent error code. */
export function errorMessage(code: AgentErrorCode) {
  if (!Object.hasOwn(messages, code)) throw new TypeError('Unknown agent error code');
  return messages[code];
}
