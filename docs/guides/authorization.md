# MCP authorization

An access token can let someone call the booking server. Your app still needs to decide **which booking** they can read or change.

If the host already verifies requests, map the verified identity to fresh permissions and pass that context to the [TypeScript](../examples/typescript-mcp.md) or [Python](../examples/python-mcp.md) server. Keep bearer tokens out of tool arguments, thread data and model inputs.

## Host responsibilities

Route only trusted hosts, preserve Origin through proxies and construct Fetch URLs from a trusted public origin. Both adapters return HTTP 403 for a disallowed Origin. Enforce rate limits, validate inputs and expose only sanitized output fields. Explicitly enable each MCP tool and recheck permissions in the service at execution.

TypeScript checks the request URL against the protected resource in `protectMcp`. Route only requests for the trusted public host to Fetch. Python uses the MCP transport's Host allowlist. With OAuth it defaults to the authority of `resource_server_url`, including a non-default port. Without OAuth, pass a nonempty `allowed_hosts` list. An explicit list overrides the default when routing through a trusted proxy.

## OAuth

For a protected resource, use a trusted issuer.

1. Verify the signature or use introspection. Check the issuer, expiry and claims.
2. Return the token’s actual resource and scopes. Never substitute the expected audience when it is missing.
3. Let the MCP SDK check the resource and required scopes. Require a user identity for guest-specific access.

## TypeScript

Pass the options below to `protectMcp` followed by an async handler. The handler receives a Fetch request and the verified identity with the raw token removed, and returns a response.

| Property | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `resource` | URL | Yes | — | Public HTTPS MCP endpoint. |
| `issuer` | URL | Yes | — | Trusted HTTPS authorization server. |
| `verifier` | OAuthTokenVerifier | Yes | — | Verify the bearer token. |
| `scopes` | string[] | No | `[]` | Scopes required for access. |

The verifier uses `@agent-inside/auth`. Route both the resource and its metadata path to this Fetch handler. Use the official OAuthTokenVerifier contract. For invalid credentials return the SDK's invalid-token error from the verifier. Supply your MCP `server` and a `resolveGuest` function that maps verified identities to app permissions.

```ts
import { protectMcp } from '@agent-inside/auth'
import { resolveGuest, verifier } from './auth'
import { server } from './mcp-server'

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

Use the wheel's MCP extra. The official Python SDK provides middleware and resource metadata. Supply its TokenVerifier and AuthSettings together. The host supplies `tools`, `verifier`, `resolve_guest` and `storage_for`.

```python
from mcp.server.auth.settings import AuthSettings
from agent_inside.mcp import create_mcp_server
from auth import resolve_guest, verifier
from tools import tools
from database import storage_for

app = create_mcp_server("venue", version="1", tools=tools, storage=storage_for,
    context=lambda req: resolve_guest(req.user.access_token.subject),
    auth=AuthSettings(issuer_url="https://login.example.org/oauth",
        resource_server_url="https://example.org/mcp", validate_token_resource=True,
        required_scopes=["booking"]), token_verifier=verifier)
```

## Verify the deployment

| Check | Expected response |
| --- | --- |
| `/.well-known/oauth-protected-resource/mcp` | Metadata for the public MCP resource |
| Token for a different audience | 401 |
| Valid token without the booking scope | 403 |

See [Fetch tests](../../test/auth.mjs) and [ASGI tests](../../test/mcp_change.py).
