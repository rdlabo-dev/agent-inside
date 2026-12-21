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
