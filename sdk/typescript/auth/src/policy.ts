import type { AuthenticatedAccess, RequestAccess } from './access.js';
import type { Tools } from '@agent-inside/core';

/** Verified user and stable, application-defined identity fields. Supply identifiers only. */
export interface Principal {
  readonly userId: string;
  readonly [field: string]: string | null | undefined;
}

/** Access shared by the current membership and this credential. */
export interface Grant {
  readonly scopes: readonly string[];
  readonly resourceIds?: readonly string[];
}

/** Snapshot taken by the issuer at consent. */
export interface Identity extends Grant {
  credentialVersion: string;
  principal: Principal;
  /** Unix milliseconds when supplied by the verifier. */
  expiresAt?: number;
}

type Tool = Tools[string];
/** Resolve current access once per request. Supplying resourceIds requires an explicit selection. */
export interface Access<C extends object> extends Grant {
  /** Bind application services only after narrowing the grant. Return null to deny. */
  context(grant: Grant): C | null | Promise<C | null>;
  /** Change on visibility changes. Never reuse within a credential lifetime. */
  accessVersion: string;
  /** Stable across role changes, unique per membership. Defaults to accessVersion. */
  credentialVersion?: string;
  /** Permit the signed-in owner to issue personal tokens within their current scopes. */
  canIssueTokens?: boolean;
  /** Only identify operations this member may discover and obtain through additional OAuth consent. */
  stepUp?(context: C, tool: Tool): readonly string[] | undefined;
  /** Use an existing approval journal. Core still requires confirmation when no approval is available. */
  consumeApproval?: RequestAccess<C>['consumeApproval'];
}

export interface Policy<C extends object> {
  /** Return null when the membership is revoked. */
  authorize(principal: Principal): Promise<Access<C> | null>;
}

export function validId(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.trim() === value;
}
export function validExpiry(expiresAt: number) {
  return Number.isSafeInteger(expiresAt) && expiresAt > Date.now();
}

export function validScopes(scopes: unknown): scopes is readonly string[] {
  return (
    Array.isArray(scopes) &&
    Array.from(scopes).every(s => typeof s === 'string' && /^[\x21\x23-\x5b\x5d-\x7e]+$/.test(s))
  );
}

export function validSelection(
  available: readonly string[] | undefined,
  ids: unknown,
): ids is readonly string[] | undefined {
  if (available === undefined) return ids === undefined;
  return (
    Array.isArray(ids) &&
    ids.length > 0 &&
    new Set(ids).size === ids.length &&
    Array.from(ids).every(id => validId(id) && available.includes(id))
  );
}

export function snapshot(input: Principal): Principal {
  const fields = Object.entries(input).filter(([, value]) => value !== undefined);
  if (
    !fields.some(([name, value]) => name === 'userId' && validId(value)) ||
    fields.some(([name, value]) => !validId(name) || (value !== null && !validId(value)))
  )
    throw new TypeError('Invalid principal');
  // Use the same canonical identity for grant refresh, listing and revocation.
  fields.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return Object.freeze(Object.fromEntries(fields)) as Principal;
}
export async function resolveAccess<C extends object>(policy: Policy<C>, principal: Principal) {
  const access = await policy.authorize(principal);
  if (!access) return null;
  const { scopes, resourceIds, accessVersion, credentialVersion = accessVersion } = access;
  if (
    typeof access.context !== 'function' ||
    !validScopes(scopes) ||
    (resourceIds !== undefined && (!Array.isArray(resourceIds) || !Array.from(resourceIds).every(validId))) ||
    !validId(accessVersion) ||
    !validId(credentialVersion)
  )
    throw new TypeError('Invalid application access');
  return {
    access,
    scopes: [...new Set(scopes)],
    resourceIds: resourceIds && [...resourceIds],
    accessVersion,
    credentialVersion,
  };
}

export function bearerChallenge(
  metadataUrl?: string,
  error?: 'invalid_token' | 'invalid_request' | 'insufficient_scope',
) {
  const fields = [];
  if (metadataUrl) fields.push('resource_metadata="' + metadataUrl + '"');
  if (error) fields.push('error="' + error + '"');
  return fields.length ? 'Bearer ' + fields.join(', ') : 'Bearer';
}

export async function grant<C extends object>(
  policy: Policy<C>,
  identity: Identity,
  metadataUrl?: string,
): Promise<AuthenticatedAccess<C> | Response> {
  const { scopes: issued, expiresAt, credentialVersion, resourceIds: selection } = identity;
  const granted = Array.isArray(issued) ? [...issued] : undefined;
  if (!validScopes(granted) || (expiresAt !== undefined && !validExpiry(expiresAt)))
    return new Response('Unauthorized', {
      status: 401,
      headers: { 'WWW-Authenticate': bearerChallenge(metadataUrl, 'invalid_token') },
    });
  const forbidden = () => new Response('Forbidden', { status: 403 });
  try {
    // The verifier may reuse its objects while the host resolves current access.
    if (selection !== undefined && !Array.isArray(selection)) return forbidden();
    const principal = snapshot(identity.principal);
    const resourceIds = selection && Object.freeze([...selection]);
    const current = await resolveAccess(policy, principal);
    if (
      !current ||
      current.credentialVersion !== credentialVersion ||
      !validSelection(current.resourceIds, resourceIds)
    )
      return forbidden();
    const available = current.scopes;
    const scopes = available.filter(scope => granted.includes(scope));
    const requestScopes = (needed: readonly string[] | undefined) => {
      if (
        !metadataUrl ||
        !validScopes(needed) ||
        !needed.some(scope => !granted.includes(scope)) ||
        !needed.every(scope => available.includes(scope))
      )
        return;
      const requested = [...new Set(needed)].join(' ');
      return new Response('Forbidden', {
        status: 403,
        headers: {
          'WWW-Authenticate': bearerChallenge(metadataUrl, 'insufficient_scope') + ', scope="' + requested + '"',
          'Cache-Control': 'no-store',
        },
      });
    };
    const access = current.access;
    const context = await access.context({
      scopes: Object.freeze(scopes),
      resourceIds,
    });
    if (!context || typeof context !== 'object') return forbidden();
    const stepUp = metadataUrl ? access.stepUp : undefined;
    return {
      context,
      ...(access.consumeApproval && { consumeApproval: access.consumeApproval.bind(access) }),
      accessVersion: JSON.stringify([
        principal,
        current.accessVersion,
        current.credentialVersion,
        resourceIds && [...resourceIds].sort(),
        [...scopes].sort(),
      ]),
      ...(stepUp && {
        async challenge(tool: Tool) {
          const needed = stepUp.call(access, context, tool);
          return requestScopes(needed);
        },
      }),
    };
  } catch {
    return new Response('Authorization unavailable', { status: 503 });
  }
}
