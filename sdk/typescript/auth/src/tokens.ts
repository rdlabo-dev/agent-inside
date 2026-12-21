import {
  resolveAccess,
  validSelection,
  snapshot,
  validId,
  validExpiry,
  validScopes,
  type Policy,
  type Grant,
  type Principal,
} from './policy.js';

/** Requests a personal token for one principal with a nonempty scope set. */
export interface TokenInput extends Grant {
  principal: Principal;
  label: string;
  /** Unix milliseconds, or explicit null for a personal token without time-based expiry. */
  expiresAt: number | null;
}

/** Stored credential metadata, including the owning resource. */
export interface PersonalToken extends TokenInput {
  credentialVersion: string;
  /** SHA-256 digest. The bearer secret is returned only at issuance. */
  id: string;
  resource: string;
}

/** Persists personal tokens by digest and lists credentials for the specified principal. */
export interface TokenStore {
  /** Look up a personal token by ID. */
  get(id: string): Promise<PersonalToken | undefined>;
  /** Persist the personal token record. */
  put(token: PersonalToken): Promise<void>;
  /** Revoke a personal token by ID. */
  delete(id: string): Promise<void>;
  /** List the personal tokens belonging to this principal. */
  list(principal: Principal): Promise<readonly PersonalToken[]>;
}

async function digest(secret: string) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret));
  return Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('');
}

function validRequest(input: TokenInput) {
  return (
    validId(input.label) &&
    (input.expiresAt === null || validExpiry(input.expiresAt)) &&
    validScopes(input.scopes) &&
    input.scopes.length > 0
  );
}

function ownsToken(token: PersonalToken, ownerKey: string, resource: string) {
  return token.resource === resource && JSON.stringify(snapshot(token.principal)) === ownerKey;
}

export function personalTokens<C extends object>(storage: TokenStore, resource: string, policy: Policy<C>) {
  return {
    /** Issue a personal token within the current grant and selected resources. */
    async issue({ principal, scopes, label, expiresAt, resourceIds }: TokenInput) {
      if (!Array.isArray(scopes) || (resourceIds !== undefined && !Array.isArray(resourceIds)))
        throw new TypeError('Invalid personal token');
      const input = {
        ...(resourceIds && { resourceIds: [...resourceIds] }),
        principal: snapshot(principal),
        scopes: [...scopes],
        label,
        expiresAt,
      };
      if (!validRequest(input)) throw new TypeError('Invalid personal token');
      const access = await resolveAccess(policy, input.principal);
      if (access?.access.canIssueTokens !== true || !input.scopes.every(scope => access.scopes.includes(scope)))
        throw new TypeError('Invalid token scopes');
      if (!validSelection(access.resourceIds, input.resourceIds)) throw new TypeError('Invalid token selection');
      const secret = 'ai_pat_' + crypto.randomUUID() + crypto.randomUUID();
      const id = await digest(secret);
      await storage.put({ ...input, credentialVersion: access.credentialVersion, id, resource });
      return { id, secret };
    },
    /** List personal tokens for this principal and resource. */
    async list(principal: Principal) {
      const owner = snapshot(principal);
      const ownerKey = JSON.stringify(owner);
      return (await storage.list(owner))
        .filter(t => ownsToken(t, ownerKey, resource))
        .map(({ id, label, scopes, resourceIds, expiresAt }) => ({
          id,
          label,
          scopes: [...scopes],
          ...(resourceIds !== undefined && { resourceIds: [...resourceIds] }),
          expiresAt,
        }));
    },
    /** Remove a token only when it belongs to this principal and resource. */
    async revoke(principal: Principal, id: string) {
      const ownerKey = JSON.stringify(snapshot(principal));
      const token = await storage.get(id);
      if (token && ownsToken(token, ownerKey, resource)) await storage.delete(id);
    },
    async verify(secret: string) {
      const id = await digest(secret);
      const token = await storage.get(id);
      if (
        !token ||
        'restriction' in token ||
        ('parent' in token && token.parent !== undefined) ||
        !validId(token.credentialVersion) ||
        token.id !== id ||
        token.resource !== resource ||
        !validRequest(token)
      )
        return;
      return {
        ...token,
        expiresAt: token.expiresAt ?? undefined,
      };
    },
  };
}
