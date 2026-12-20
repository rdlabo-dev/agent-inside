import { errorMessage, type AgentErrorCode } from '../types/errors.js';

const statuses = {
  invalid_request: 400,
  forbidden: 403,
  method_not_allowed: 405,
  unsupported_media_type: 415,
  thread_not_found: 404,
  thread_conflict: 409,
  exhausted: 422,
  budget_exceeded: 429,
  rate_limited: 429,
  unavailable: 503,
  cancelled: 499,
  internal_error: 500,
} satisfies Record<AgentErrorCode, number>;

// Only runtime errors may cross the stream boundary. Never relay arbitrary
// response bodies, exception messages or upstream diagnostics.
const codes = new WeakMap<Response, AgentErrorCode>();

/** Create a JSON error response with the HTTP status for the code and an optional public message. */
export function agentError(code: AgentErrorCode, message?: string) {
  const fallback = errorMessage(code);
  const status = statuses[code];
  const headers = new Headers({ 'Cache-Control': 'no-store' });
  if (status === 405) headers.set('Allow', 'POST');
  const response = Response.json({ code, message: message ?? fallback }, { status, headers });
  codes.set(response, code);
  return response;
}

export function responseCode(response: Response) {
  return codes.get(response) ?? statusCode(response.status);
}
function statusCode(status: number): AgentErrorCode {
  switch (status) {
    case statuses.forbidden:
      return 'forbidden';
    case statuses.budget_exceeded:
      return 'budget_exceeded';
    case statuses.unavailable:
      return 'unavailable';
    default:
      return 'internal_error';
  }
}

export function streamError(status: number, response?: Response) {
  const code = (response && codes.get(response)) ?? statusCode(status);
  return JSON.stringify({ status, code, message: errorMessage(code) });
}
