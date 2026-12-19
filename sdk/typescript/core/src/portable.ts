import type { PortableTools, ToolServices } from './tools/registry.js';
import type { HostApproval, ToolPreview } from './tools/preview.js';
export { knownKeys } from './utils/options.js';
export type { AgentEvent } from './types/events.js';
export type { PortableTools, ToolServices };
export type { ToolPreview };

/** Scope required to issue a personal token through delegation. */
export const tokenIssueScope = 'tokens.issue';

/** The trusted context and optional host checks for one tool request. */
export interface ToolAccess<C> {
  /** Limit this request to reads and proposals, even when a tool can write without confirmation. */
  readOnly?: boolean;
  /** Challenge a disclosable operation that needs additional OAuth consent. */
  challenge?: ((tool: PortableTools[string]) => Promise<Response | undefined>) | undefined;
  context: C;
  /** Match this principal's exact, unexpired approval once and return its business idempotency key. */
  consumeApproval?: HostApproval | undefined;
}
