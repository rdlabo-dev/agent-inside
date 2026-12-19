import { scopeGrant, tokenIssueScope } from '@agent-inside/core/access';
import type { PortableTools, ToolPreview } from '@agent-inside/core/portable';

/** The verified user. Supply tenant and scope only when they are part of the app's identity. */
export interface Principal {
  readonly userId: string;
  readonly tenantId?: string;
  readonly scopeId?: string | null;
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
  clientId?: string;
  grantId?: string;
  /** Unix milliseconds. Required to delegate a token. */
  expiresAt?: number;
}

type Tool = PortableTools[string];
/** Resolve current access once per request. Supplying resourceIds requires an explicit selection. */
export interface Access<C extends object> extends Grant {
  /** Bind application services only after narrowing the grant. Return null to deny. */
  context(grant: Grant): C | null | Promise<C | null>;
  /** Change on visibility changes. Never reuse within a credential lifetime. */
  accessVersion: string;
  /** Stable across role changes, unique per membership. Defaults to accessVersion. */
  credentialVersion?: string;
  /** Only identify operations this member may discover and obtain through additional OAuth consent. */
  stepUp?(context: C, tool: Tool): readonly string[] | undefined;
  /** Use an existing approval journal. Core still requires confirmation when no approval is available. */
  consumeApproval?(name: string, input: unknown, preview: ToolPreview): Promise<string | undefined>;
}

export interface Policy<C extends object> {
  /** Return null when the membership is revoked. */
  authorize(principal: Principal): Promise<Access<C> | null>;
}

export function validId(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.trim() === value;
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

export function snapshot({ userId, tenantId, scopeId }: Principal): Principal {
  if (
    !validId(userId) ||
    (tenantId !== undefined && !validId(tenantId)) ||
    (scopeId !== undefined && scopeId !== null && !validId(scopeId))
  )
    throw new TypeError('Invalid principal');
  return Object.freeze({
    userId,
    ...(tenantId !== undefined && { tenantId }),
    ...(scopeId !== undefined && { scopeId }),
  });
}
export function knownKeys(value: object, keys: readonly string[]) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  for (
    let current: object | null = value;
    current && current !== Object.prototype;
    current = Object.getPrototypeOf(current)
  ) {
    for (const key of Object.getOwnPropertyNames(current)) {
      if (current !== value && key === 'constructor') continue;
      if (!keys.includes(key)) return false;
    }
  }
  return true;
}
export async function resolveAccess<C extends object>(policy: Policy<C>, input: Principal) {
  const access = await policy.authorize(snapshot(input));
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
  return { access, scopes: [...new Set(scopes)], resourceIds, accessVersion, credentialVersion };
}

export interface Dispatch<C extends object> {
  context: C;
  accessVersion: string;
  /** Return a challenge only for a disclosable scope denial. */
  challenge?(tool: Tool): Promise<Response | undefined>;
  /** Consume the current caller's exact approval once. */
  consumeApproval?: Access<C>['consumeApproval'];
}

export function bearerChallenge(metadataUrl?: string) {
  return metadataUrl ? 'Bearer resource_metadata="' + metadataUrl + '"' : 'Bearer';
}

export async function grant<C extends object>(
  policy: Policy<C>,
  identity: Identity,
  source: 'oauth' | 'personal',
  metadataUrl: string | undefined,
  required: readonly string[] = [],
  supported?: readonly string[],
): Promise<Dispatch<C> | Response> {
  const challenge = bearerChallenge(metadataUrl);
  if (
    !validScopes(identity.scopes) ||
    (identity.expiresAt !== undefined &&
      (!Number.isSafeInteger(identity.expiresAt) || identity.expiresAt <= Date.now()))
  )
    return new Response('Unauthorized', { status: 401, headers: { 'WWW-Authenticate': challenge } });
  const forbidden = () => new Response('Forbidden', { status: 403 });
  try {
    const current = await resolveAccess(policy, identity.principal);
    const { resourceIds } = identity;
    if (
      !current ||
      current.credentialVersion !== identity.credentialVersion ||
      !validSelection(current.resourceIds, resourceIds)
    )
      return forbidden();
    const { scopes } = scopeGrant({ current: current.scopes, scopes: identity.scopes });
    if (!required.every(scope => scopes.includes(scope))) return forbidden();
    const access = current.access;
    const context = await access.context({
      scopes: Object.freeze(scopes),
      resourceIds: resourceIds && Object.freeze([...resourceIds]),
    });
    if (!context || typeof context !== 'object') return forbidden();
    const stepUp = source === 'oauth' && metadataUrl ? access.stepUp : undefined;
    return {
      context,
      ...(access.consumeApproval && { consumeApproval: access.consumeApproval.bind(access) }),
      accessVersion: JSON.stringify([
        snapshot(identity.principal),
        current.accessVersion,
        current.credentialVersion,
        resourceIds && [...resourceIds].sort(),
        [...scopes].sort(),
      ]),
      ...(stepUp && {
        async challenge(tool: Tool) {
          const needed = stepUp.call(access, context, tool);
          if (
            !validScopes(needed) ||
            !needed.some(scope => !identity.scopes.includes(scope)) ||
            needed.includes(tokenIssueScope) ||
            !scopeGrant({ current: current.scopes, scopes: supported ?? current.scopes, requested: needed })
              .allowsRequested
          )
            return;
          const requested = [...new Set([...required, ...needed])].join(' ');
          return new Response('Forbidden', {
            status: 403,
            headers: {
              'WWW-Authenticate': challenge + ', error="insufficient_scope", scope="' + requested + '"',
              'Cache-Control': 'no-store',
            },
          });
        },
      }),
    };
  } catch {
    return new Response('Authorization unavailable', { status: 503 });
  }
}
