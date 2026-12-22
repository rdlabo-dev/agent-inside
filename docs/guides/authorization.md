# MCP authorization

Derive tool context from the authenticated caller on each request. If your host already verifies callers, pass the context directly to the [TypeScript](../typescript/mcp.md) or [Python](../python/mcp.md) server.

## OAuth

The issuer's verifier must validate signature or introspection, issuer, expiry and claims, and return the **actual** resource and scopes. Never fill in the expected audience for a token that lacks one. The MCP SDK checks the resource and required scopes. Map the verified identity to current app permissions. Do not put tokens in tool arguments, thread data or model inputs. Keep host rate limiting enabled.

## TypeScript

For this verifier, run `npm install @agent-inside/auth@0.3.0`. Route both the resource and its metadata path to this Fetch handler. Use the official OAuthTokenVerifier contract. For invalid credentials return the SDK's invalid-token error from the verifier. Supply your MCP `server` and a `resolveGuest` function that maps verified identities to app permissions.

```ts
import { protectMcp } from '@agent-inside/auth'

const fetch = protectMcp({
  resource: new URL('https://example.org/mcp'),
  issuer: new URL('https://login.example.org/oauth'),
  verifier, scopes: ['booking'],
}, async (request, identity) => {
  const context = await resolveGuest(identity)
  return server.handle(request, { context })
})
```

## Python

Use the wheel's MCP extra. The official Python SDK provides middleware and resource metadata. Supply its TokenVerifier and AuthSettings together. The host supplies `tools`, `verifier` and `resolve_guest`.

```python
from mcp.server.auth.settings import AuthSettings
from agent_inside.mcp import create_mcp_server

app = create_mcp_server("venue", version="1", tools=tools,
    allowed_hosts=["example.org"], context=lambda req: resolve_guest(req.user.access_token.subject),
    auth=AuthSettings(issuer_url="https://login.example.org/oauth",
        resource_server_url="https://example.org/mcp", validate_token_resource=True,
        required_scopes=["booking"]), token_verifier=verifier)
```

## Verify the deployment

Use a single trusted issuer and reject absent user identity for guest-specific access. Test discovery at `/.well-known/oauth-protected-resource/mcp`, invalid audience (401) and insufficient scope (403). See [Fetch tests](../../test/auth.mjs) and [ASGI tests](../../test/mcp_change.py).
