import type { Identity, OAuthVerifier } from './index.js';
import { validExpiry } from './policy.js';
import { checkKeys } from './options.generated.js';

type Consent = { tenantId?: string; scopeId?: string | null } & Pick<Identity, 'credentialVersion' | 'resourceIds'>;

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
 * Store credentialVersion and any tenantId, scopeId and resourceIds in props at consent.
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
      const { tenantId, scopeId, credentialVersion, resourceIds } = props;
      return {
        principal: { userId, tenantId, scopeId },
        credentialVersion,
        scopes: scope,
        resourceIds,
        expiresAt,
      };
    },
  };
}
