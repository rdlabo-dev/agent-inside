import type { AuthenticatedAccess } from './access.js';
import { personalTokens, type TokenStore } from './tokens.js';
import { knownKeys } from './options.generated.js';
import { bearerChallenge, grant, type Identity, type Policy } from './policy.js';
export type { PersonalToken, TokenStore, TokenInput } from './tokens.js';
export type { Identity, Access, Principal, Grant } from './policy.js';

/** Verifies OAuth bearer tokens for the requested resource and returns the identity recorded at consent. */
export interface OAuthVerifier {
  issuer: string;
  /** Use the issuer SDK to validate signature, issuer, expiration and resource. */
  verify(token: string, resource: string): Promise<Identity | null>;
}
/** Configures an HTTPS resource with a personal token store, an OAuth verifier, or both. */
export type AuthOptions<C extends object> = Policy<C> & { resource: string } & (
    { storage: TokenStore; oauth?: OAuthVerifier } | { oauth: OAuthVerifier; storage?: TokenStore }
  );

function endpoint(value: string) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash)
    throw new TypeError('Expected an HTTPS endpoint without credentials, query or fragment');
  return url;
}

type PersonalTokens = Pick<ReturnType<typeof personalTokens>, 'issue' | 'list' | 'revoke'>;
/** Pass this verifier directly to createMcpServer. */
export interface ResourceAuth<C extends object> {
  /** Verify credentials and resolve a fresh tool context or return an HTTP denial. */
  authenticate(request: Request): Promise<AuthenticatedAccess<C> | Response>;
}

interface Metadata {
  metadataUrl: string;
  /** Return the protected resource metadata response. */
  metadata(): Response;
}
type Capabilities<O> = (O extends { oauth: OAuthVerifier } ? Metadata : unknown) &
  (O extends { storage: TokenStore } ? { tokens: PersonalTokens } : unknown);

/** OAuth discovery and personal tokens are exposed only when configured. */
export function createAuth<C extends object, O extends AuthOptions<C>>(
  options: O & Policy<C>,
): ResourceAuth<C> & Capabilities<O>;
export function createAuth<C extends object>(
  options: AuthOptions<C>,
): ResourceAuth<C> & Partial<Metadata & { tokens: PersonalTokens }> {
  const { storage, oauth, resource, authorize } = options;
  if (!knownKeys(options, ['storage', 'oauth', 'resource', 'authorize']))
    throw new TypeError('Unsupported auth option');
  if (typeof authorize !== 'function') throw new TypeError('Expected an authorize function');

  if (storage !== undefined) {
    for (const key of ['get', 'put', 'delete', 'list'] as const)
      if (typeof storage?.[key] !== 'function') throw new TypeError('Expected storage.' + key);
  }
  if (oauth !== undefined && typeof oauth?.verify !== 'function') throw new TypeError('Expected oauth.verify');

  const policy: Policy<C> = {
    authorize: authorize.bind(options),
  };
  if (!storage && !oauth) throw new TypeError('An MCP resource requires storage or OAuth');
  if (!resource) throw new TypeError('Supply an MCP resource URL');
  const url = endpoint(resource);
  if (oauth) endpoint(oauth.issuer);
  const metadata = oauth
    ? new URL('/.well-known/oauth-protected-resource' + (url.pathname === '/' ? '' : url.pathname), url)
    : undefined;
  const tokens = storage ? personalTokens(storage, resource, policy) : undefined;
  const unauthorized = (error?: 'invalid_token') =>
    new Response('Unauthorized', {
      status: 401,
      headers: { 'WWW-Authenticate': bearerChallenge(metadata?.href, error) },
    });
  async function authenticate(request: Request) {
    const target = new URL(request.url);
    if (target.origin !== url.origin || target.pathname !== url.pathname) return unauthorized();
    const header = request.headers.get('authorization');
    if (!header || !/^Bearer(?:\s|$)/i.test(header)) return unauthorized();
    const secret = /^Bearer +([^,\s]+)$/i.exec(header)?.[1];
    if (!secret)
      return new Response('Bad Request', {
        status: 400,
        headers: { 'WWW-Authenticate': bearerChallenge(metadata?.href, 'invalid_request') },
      });
    try {
      const pat = tokens && secret.startsWith('ai_pat_');
      const identity = pat ? await tokens?.verify(secret) : await oauth?.verify(secret, resource);
      if (!identity) return unauthorized('invalid_token');
      return await grant(policy, identity, pat ? undefined : metadata?.href);
    } catch {
      return new Response('Authorization unavailable', { status: 503 });
    }
  }
  return {
    authenticate,
    ...(tokens && { tokens: { issue: tokens.issue, list: tokens.list, revoke: tokens.revoke } }),
    ...(oauth &&
      metadata && {
        metadataUrl: metadata.href,
        metadata: () =>
          Response.json({ resource, authorization_servers: [oauth.issuer], bearer_methods_supported: ['header'] }),
      }),
  };
}
