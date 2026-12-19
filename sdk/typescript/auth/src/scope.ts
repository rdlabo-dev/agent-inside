import { scopeGrant as evaluate } from '@agent-inside/core/access';

import { tokenIssueScope } from './token-scope.js';

/** Check current membership, requested scopes and delegation against the verified credential. */
export function scopeGrant(input: Parameters<typeof evaluate>[1]) {
  return evaluate(tokenIssueScope, input);
}
