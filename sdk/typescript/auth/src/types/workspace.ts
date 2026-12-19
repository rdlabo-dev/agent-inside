import type { Grant } from '../policy.js';
import type { ToolPreview } from '@agent-inside/core';
import type { TokenOptions } from '../workspace-policy.js';

/** Describes an OAuth grant or personal token that the user can inspect or revoke. */
export type WorkspaceConnection = Grant & {
  id: string;
  label: string;
} & ({ kind: 'grant' } | { kind: 'token'; expiresAt: number | null; lastUsedAt?: number });
/** Shows the requesting client, preview and expiry for an action awaiting the user’s decision. */
export interface WorkspaceApproval {
  id: string;
  client: string;
  name: string;
  preview: Omit<ToolPreview, 'revision'>;
  expiresAt: number;
}
/** Combines the MCP endpoint, linked clients, pending approvals and token settings for the current account. */
export interface WorkspaceConnections {
  endpoint: string;
  approvalMinutes: number;
  tokenOptions: TokenOptions | null;
  items: readonly WorkspaceConnection[];
  pending: readonly WorkspaceApproval[];
}
