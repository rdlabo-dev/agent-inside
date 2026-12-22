import {
  getOAuthProtectedResourceMetadataUrl,
  verifyBearerToken,
  bearerAuthChallengeResponse,
  type AuthInfo,
  type OAuthTokenVerifier,
} from '@modelcontextprotocol/server';

/**
 * Mount at the public MCP URL and its RFC 9728 metadata path.
 * @param options - Public resource, issuer, token verifier and required scopes.
 * @param handle - Receive the verified identity without the raw bearer token.
 */
export function protectMcp(
  {
    resource,
    issuer,
    verifier,
    scopes = [],
  }: {
    resource: URL;
    issuer: URL;
    verifier: OAuthTokenVerifier;
    scopes?: string[];
  },
  handle: (request: Request, identity: Omit<AuthInfo, 'token'>) => Promise<Response>,
) {
  for (const url of [resource, issuer]) {
    if (url.protocol !== 'https:' || url.username || url.password || url.hash || url.search)
      throw new TypeError('Expected an HTTPS resource and issuer');
  }
  const metadata = getOAuthProtectedResourceMetadataUrl(resource);
  const options = {
    verifier,
    expectedResource: resource,
    requiredScopes: scopes,
    resourceMetadataUrl: metadata,
  };
  return async (request: Request) => {
    const url = new URL(request.url);
    if (url.href === metadata && request.method === 'GET')
      return Response.json({
        resource: resource.href,
        authorization_servers: [issuer.href],
        scopes_supported: scopes,
        bearer_methods_supported: ['header'],
      });
    if (url.href !== resource.href) return new Response(null, { status: 404 });
    // RFC 6750 allows multiple spaces. The SDK splits on a single space.
    const bearer = request.headers.get('authorization')?.match(/^Bearer +([A-Za-z0-9._~+/-]+=*)$/i)?.[1];
    let identity;
    try {
      const { token, ...claims } = await verifyBearerToken(bearer ? `Bearer ${bearer}` : null, options);
      identity = claims;
    } catch (error) {
      return bearerAuthChallengeResponse(error, options);
    }
    return handle(request, identity);
  };
}
