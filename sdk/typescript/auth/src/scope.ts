import { tokenIssueScope } from './token-scope.js';

/** Check current membership, requested scopes and delegation against the verified credential. */
export function scopeGrant({
  current,
  scopes: granted,
  requested = [],
  delegation,
}: {
  current: readonly string[];
  scopes: readonly string[];
  requested?: readonly string[];
  delegation?: {
    active: readonly string[];
    required: readonly string[];
    expiresAt: number;
    parentExpiresAt: number;
  };
}) {
  const scopes = current.filter(scope => granted.includes(scope));
  const allowsRequested = requested.every(scope => scopes.includes(scope));
  const canIssue =
    allowsRequested && requested.length > 0 && scopes.includes(tokenIssueScope) && !requested.includes(tokenIssueScope);
  const canDelegate =
    canIssue &&
    !!delegation &&
    Number.isSafeInteger(delegation.expiresAt) &&
    Number.isSafeInteger(delegation.parentExpiresAt) &&
    Date.now() < delegation.expiresAt &&
    delegation.expiresAt <= delegation.parentExpiresAt &&
    delegation.active.includes(tokenIssueScope) &&
    requested.every(scope => delegation.active.includes(scope)) &&
    delegation.required.every(scope => requested.includes(scope));
  return { scopes, allowsRequested, canIssue, canDelegate };
}
