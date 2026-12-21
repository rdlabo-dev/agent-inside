import type { Identity, OAuthVerifier } from './index.js';
import { snapshot, validExpiry } from './policy.js';
import { checkKeys } from './options.generated.js';

type Consent = Pick<Identity, 'credentialVersion' | 'resourceIds'> &
  (
    | { principal: Readonly<Record<string, string | null>> & { userId?: never }; tenantId?: never; scopeId?: never }
    | { principal?: never; tenantId?: string; scopeId?: string | null }
  );

function owner(userId: string, props: Consent) {
  if (!('principal' in props)) return { userId, tenantId: props.tenantId, scopeId: props.scopeId };
  const fields = props.principal;
  if (
    !fields ||
    typeof fields !== 'object' ||
    Array.isArray(fields) ||
    'userId' in fields ||
    'tenantId' in props ||
    'scopeId' in props
  )
    return null;
  try {
    return snapshot({ ...fields, userId });
  } catch {
    return null;
  }
}

// Structural subset of Cloudflare's AuthorizationServerBinding<Consent>.
// The resource Worker does not load the issuer package.
interface Binding {
  validateToken(
    resource: string,
    token: string,
  ): Promise<{
    userId: string;
    audience: string;
    scope: readonly string[];
    expiresAt: number;
    props: Consent;
  } | null>;
}

/** Verify OAuth tokens through a private Cloudflare Service Binding. Pass the result to createAuth as oauth.
 * Store credentialVersion, selected principal identifiers and resourceIds in props at consent.
 */
export function cloudflare(options: { issuer: string; binding: Binding }): OAuthVerifier {
  checkKeys(options, ['issuer', 'binding'], 'cloudflare');
  const { issuer, binding } = options;
  if (typeof binding?.validateToken !== 'function') throw new TypeError('Expected binding.validateToken');
  return {
    issuer,
    async verify(token, target) {
      const verified = await binding.validateToken(target, token);
      if (!verified?.props || verified.audience !== target) return null;
      const { userId, scope, props } = verified;
      if (typeof verified.expiresAt !== 'number') return null;
      const expiresAt = verified.expiresAt * 1000;
      if (!validExpiry(expiresAt)) return null;
      if (typeof props !== 'object' || Array.isArray(props)) return null;
      const principal = owner(userId, props);
      if (!principal) return null;
      const { credentialVersion, resourceIds } = props;
      return {
        principal,
        credentialVersion,
        scopes: scope,
        resourceIds,
        expiresAt,
      };
    },
  };
}
