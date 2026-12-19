import { resourceRoutes } from './resource-routes.js';
import { personalTokens, type TokenOptions } from './tokens.js';
export { scopeGrant } from './scope.js';
export { tokenIssueScope } from './token-scope.js';
import { knownKeys } from './options.generated.js';
import { bearerChallenge, grant, type Identity, type Policy, type Dispatch } from './policy.js';
export type { PersonalToken, TokenStore, TokenInput } from './tokens.js';
export type { Identity, Access, Principal, Grant } from './policy.js';

/** Verifies OAuth bearer tokens for the requested resource and returns the identity recorded at consent. */
export interface OAuthVerifier {
  issuer: string;
  /** Use the issuer SDK to validate signature, issuer, expiration and resource. */
  verify(token: string, resource: string): Promise<Identity | null>;
}
/** Configures an HTTPS resource with a personal token store, an OAuth verifier, or both. */
export type AuthOptions<C extends object> = Policy<C> &
  (
    | { resource: string; storage: TokenOptions['storage']; oauth?: never; activeScopes?: never }
    | { resource: string; oauth: OAuthVerifier; storage?: never; activeScopes?: never }
    | ({ resource: string; oauth: OAuthVerifier } & TokenOptions)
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
  authenticate(request: Request): Promise<Dispatch<C> | Response>;
}

interface Metadata {
  metadataUrl: string;
  /** Return the protected resource metadata response. */
  metadata(): Response;
}
interface Issuer {
  /** Handle a delegated personal token request. */
  issueToken(request: Request): Promise<Response>;
}

type Capabilities<O> = (O extends { oauth: OAuthVerifier } ? Metadata : unknown) &
  (O extends TokenOptions ? { tokens: PersonalTokens } : unknown) &
  (O extends Required<TokenOptions> ? Issuer : unknown);

/** OAuth discovery, personal tokens and delegation are exposed only when configured. */
export function createAuth<C extends object, O extends AuthOptions<C>>(
  options: O & Policy<C>,
): ResourceAuth<C> & Capabilities<O>;
export function createAuth<C extends object>(
  options: AuthOptions<C>,
): ResourceAuth<C> & Partial<Metadata & Issuer & { tokens: PersonalTokens }> {
  const { storage, oauth, resource, authorize, activeScopes } = options;
  if (!knownKeys(options, ['storage', 'oauth', 'resource', 'authorize', 'activeScopes']))
    throw new TypeError('Unsupported auth option');
  if (typeof authorize !== 'function') throw new TypeError('Expected an authorize function');

  if (activeScopes !== undefined && typeof activeScopes !== 'function')
    throw new TypeError('Expected an activeScopes function');
  if (storage !== undefined) {
    for (const key of ['get', 'put', 'delete', 'list'] as const)
      if (typeof storage?.[key] !== 'function') throw new TypeError('Expected storage.' + key);
  }
  if (oauth !== undefined && typeof oauth?.verify !== 'function') throw new TypeError('Expected oauth.verify');

  const policy: Policy<C> = {
    authorize: authorize.bind(options),
  };
  if (activeScopes !== undefined && (!storage || !oauth)) throw new TypeError('Delegation requires storage and OAuth');
  if (!storage && !oauth) throw new TypeError('An MCP resource requires storage or OAuth');
  if (!resource) throw new TypeError('Supply an MCP resource URL');
  const url = endpoint(resource);
  if (oauth) endpoint(oauth.issuer);
  const routes = resourceRoutes(url);
  const metadata = oauth ? new URL(routes.resourceMetadata, url) : undefined;
  const tokens = storage
    ? personalTokens({ storage, activeScopes: activeScopes?.bind(options) }, resource, policy)
    : undefined;
  const unauthorized = (error?: 'invalid_token') =>
    new Response('Unauthorized', {
      status: 401,
      headers: { 'WWW-Authenticate': bearerChallenge(metadata?.href, error) },
    });
  async function handle(request: Request, issue: true): Promise<Response>;
  async function handle(request: Request, issue: false): ReturnType<ResourceAuth<C>['authenticate']>;
  async function handle(request: Request, issue: boolean) {
    const target = new URL(request.url);
    const path = issue ? routes.issue : routes.resource;
    if (target.origin !== url.origin || target.pathname !== path) return unauthorized();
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
      if (issue && pat) return new Response('Forbidden', { status: 403 });
      const identity = pat ? await tokens?.verify(secret) : await oauth?.verify(secret, resource);
      if (!identity) return unauthorized('invalid_token');
      if (issue) return tokens ? await tokens.delegate(request, identity) : new Response(null, { status: 403 });
      return await grant(policy, identity, pat ? 'personal' : 'oauth', metadata?.href);
    } catch {
      return new Response('Authorization unavailable', { status: 503 });
    }
  }
  return {
    authenticate: request => handle(request, false),
    ...(tokens && { tokens: { issue: tokens.issue, list: tokens.list, revoke: tokens.revoke } }),
    ...(activeScopes && { issueToken: (request: Request) => handle(request, true) }),
    ...(oauth &&
      metadata && {
        metadataUrl: metadata.href,
        metadata: () =>
          Response.json({ resource, authorization_servers: [oauth.issuer], bearer_methods_supported: ['header'] }),
      }),
  };
}
