import { createAuth, type Identity, type Principal } from './index.js';
import { checkKeys } from './options.generated.js';
import type { Dispatch, Policy } from './policy.js';

type Consent = Omit<Principal, 'userId'> & Pick<Identity, 'credentialVersion' | 'resourceIds'>;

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

/** Connect an MCP resource to a Cloudflare authorization server over a private Service Binding.
 * Store credentialVersion and any tenantId, scopeId and resourceIds in props at consent.
 * Actions stay hidden without a host approval consumer.
 */
export function cloudflare<C extends object>(options: {
  authorize: Policy<C>['authorize'];
  resource: string;
  issuer: string;
  binding: Binding;
}) {
  checkKeys(options, ['resource', 'issuer', 'binding', 'authorize'], 'cloudflare');
  const { resource, issuer, binding } = options;
  if (typeof binding?.validateToken !== 'function') throw new TypeError('Expected binding.validateToken');
  const auth = createAuth({
    resource,
    authorize: options.authorize.bind(options),
    oauth: {
      issuer,
      async verify(token, target) {
        const verified = await binding.validateToken(target, token);
        if (!verified?.props || verified.audience !== target) return null;
        const { userId, scope, expiresAt, props } = verified;
        const { tenantId, scopeId, credentialVersion, resourceIds } = props;
        return {
          principal: { userId, tenantId, scopeId },
          credentialVersion,
          scopes: scope,
          resourceIds,
          expiresAt: expiresAt * 1000,
        };
      },
    },
  });
  return {
    ...auth,
    /** Revalidate the credential and membership, hiding actions without a host approval consumer. */
    async authenticate(request: Request): Promise<Response | (Dispatch<C> & { readOnly: boolean })> {
      const access = await auth.authenticate(request);
      if (access instanceof Response) return access;
      return { ...access, readOnly: !access.consumeApproval };
    },
  };
}
