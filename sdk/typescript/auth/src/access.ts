// Shared by Auth and MCP without a runtime dependency between packages.
import type { Tools, ToolPreview } from '@agent-inside/core';

export interface RequestAccess<C> {
  /** Challenge a disclosable operation that needs additional OAuth consent. */
  challenge?: ((tool: Tools[string]) => Promise<Response | undefined>) | undefined;
  context: C;
  /** Match this principal's exact, unexpired approval once and return its business idempotency key. */
  consumeApproval?:
    | undefined
    | ((approval: { key: string; name: string; input: unknown; preview: ToolPreview }) => Promise<string | undefined>);
}

export interface AuthenticatedAccess<C> extends RequestAccess<C> {
  accessVersion: string;
}

/** Resolve bearer credentials to a current tool context or an HTTP denial.
 * Pass this verifier to createMcpServer. Change accessVersion whenever effective access changes. */
export interface Authenticator<C extends object> {
  /** Check credentials and resolve access for this request. */
  authenticate(request: Request): Promise<(AuthenticatedAccess<C> & { scopes?: never }) | Response>;
}
