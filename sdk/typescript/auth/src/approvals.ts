import type { WorkspaceApproval } from './types/workspace-client.js';
import type { ToolPreview } from '@agent-inside/core/portable';
import { approvalMinutes } from './workspace-policy.js';
import type { PersonalToken } from './tokens.js';

/** Stores a proposed tool call and its approval state until consumption or expiry. */
export interface PendingAction extends WorkspaceApproval {
  owner: string;
  audience: string;
  approved: boolean;
}

/** Represents a personal token, an action awaiting consumption or a temporary token issuance record. */
export type WorkspaceRecord = PersonalToken | PendingAction | { kind: 'issuance'; id: string; expiresAt: number };

/** Live records only. Conditional writes and deletes must be atomic on the primary. */
export interface WorkspaceStore {
  /** Load a workspace record by key. */
  get(key: string): Promise<WorkspaceRecord | undefined>;
  /** Management may also display recently expired personal tokens. */
  list(owner: string, includeExpiredTokens?: boolean): Promise<readonly WorkspaceRecord[]>;
  /** Record the last use of a token at the given time. */
  recordTokenUse?(id: string, at: number): Promise<void>;
  /** Insert if absent or expired. */
  insert(key: string, owner: string, value: WorkspaceRecord): Promise<boolean>;
  /** Compare the current record id and state. A stale approval cannot consume a replacement. */
  approve(owner: string, id: string): Promise<boolean>;
  /** Atomically delete only an unapproved action. */
  decline(owner: string, id: string): Promise<boolean>;
  /** Remove a connection belonging to the specified owner. */
  remove(owner: string, id: string): Promise<boolean>;
}

export function tokenStore(store: WorkspaceStore) {
  return {
    async get(id: string) {
      const value = await store.get('token:' + id);
      return value && 'principal' in value ? value : undefined;
    },
    async list({ userId }: { userId: string }) {
      return (await store.list(userId)).filter((item): item is PersonalToken => 'principal' in item);
    },
    async put(record: PersonalToken) {
      if (!(await store.insert('token:' + record.id, record.principal.userId, record)))
        throw new Error('Duplicate token');
    },
    async delete(id: string) {
      const value = await store.get('token:' + id);
      if (value && 'principal' in value) await store.remove(value.principal.userId, id);
    },
  };
}

// Reject values whose JSON representation loses
// identity, including transformed inputs such as Set, Date and sparse arrays.
function approvalInput(value: unknown, ancestors = new Set<object>()): unknown {
  if (value === null || typeof value === 'boolean' || typeof value === 'string') return value;
  if (typeof value === 'number' && Number.isFinite(value) && !Object.is(value, -0)) return value;
  if (!value || typeof value !== 'object' || ancestors.has(value)) throw new TypeError('Expected plain JSON input');
  const array = Array.isArray(value);
  const keys = Object.keys(value);
  if (
    (!array && Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null) ||
    Reflect.ownKeys(value).length !== keys.length + Number(array) ||
    (array &&
      (Object.getPrototypeOf(value) !== Array.prototype ||
        keys.length !== value.length ||
        keys.some((k, i) => k !== String(i))))
  )
    throw new TypeError('Expected plain JSON input');
  ancestors.add(value);
  function read(key: string) {
    const field = Object.getOwnPropertyDescriptor(value, key);
    if (!field || !('value' in field)) throw new TypeError('Expected plain JSON input');
    return approvalInput(field.value, ancestors);
  }
  const snapshot = array ? keys.map(read) : Object.fromEntries(keys.sort().map(key => [key, read(key)]));
  ancestors.delete(value);
  return snapshot;
}

export function actionInbox(store: WorkspaceStore, owner: string, audience: string, client: string, binding: string) {
  return async (name: string, input: unknown, preview: ToolPreview) => {
    // Hash and persist the same immutable snapshot, before yielding to the store.
    const snapshot = approvalInput(input);
    const { summary, changes, warnings } = structuredClone(preview);
    const bytes = new TextEncoder().encode(JSON.stringify([owner, binding, name, snapshot, preview]));
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    const key = 'action:' + Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
    const current = await store.get(key);
    if (current && !('approved' in current)) throw new Error('Invalid approval record');
    if (!current || current.expiresAt <= Date.now()) {
      const created = await store.insert(key, owner, {
        id: crypto.randomUUID(),
        owner,
        audience,
        client,
        preview: { summary, changes, warnings },
        name,
        expiresAt: Date.now() + approvalMinutes * 60000,
        approved: false,
      });
      if (!created) {
        const winner = await store.get(key);
        if (
          !winner ||
          !('approved' in winner) ||
          winner.owner !== owner ||
          winner.audience !== audience ||
          winner.expiresAt <= Date.now()
        )
          throw new Error('Could not persist approval request');
      }
      return;
    }
    if (
      'approved' in current &&
      current.approved &&
      current.owner === owner &&
      current.expiresAt > Date.now() &&
      (await store.remove(owner, current.id))
    )
      return current.id;
  };
}
