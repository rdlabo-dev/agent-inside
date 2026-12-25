# MCP authentication and authorization (TypeScript)

Let anyone who can connect to your MCP server check availability, but restrict booking details to the person who made the booking.

When an MCP client asks “How many guests are on booking B42?”, how does the server identify the user and check their access?

## How authentication and authorization work

Authentication establishes who sent a request. Authorization determines what that user can do.

| Question | Where to check | Example for booking B42 |
| --- | --- | --- |
| Who is asking? | Your app’s authentication system | Map the verified identity to user U1 |
| Can this user look up bookings? | `enabled` | Check whether U1 has permission to read bookings |
| Can this user see this booking? | `execute` | Check whether U1 owns booking B42 |

If your app already authenticates requests, you can pass the verified user information directly to your tools. If you accept OAuth access tokens, [verify the token](#protect-the-mcp-server-with-oauth) first.

## Pass authenticated user information to tools

### Identify the user

Keep the [`tables` tool for checking availability](README.md#define-a-tool) and replace the code that creates the MCP server.

`resolveGuest()` takes an identifier verified by an authentication system your app trusts and returns the user’s ID and current permissions. Here, three sample users stand in for your user database.

```ts id=authorization-resolve-guest
type Context = {
  userId: string
  permission: 'none' | 'readonly' | 'readwrite'
}

const guests = new Map<string, Context>([
  ['guest-1', { userId: 'U1', permission: 'readonly' }],
  ['guest-2', { userId: 'U2', permission: 'readonly' }],
  ['guest-3', { userId: 'U3', permission: 'none' }],
])

function resolveGuest(subject: unknown): Context | undefined {
  return typeof subject === 'string' ? guests.get(subject) : undefined
}
```

### Restrict which tools a user can call

For the `getBooking` tool, set `enabled` to `canRead`. This function returns `true` only when the user can read bookings.

```ts id=authorization-can-read
function canRead(context: Context) {
  return context.permission === 'readonly' || context.permission === 'readwrite'
}
```

For user U3, `tools/list` shows only `tables`. Even a direct request for `getBooking` through `tools/call` cannot run the tool.

### Check who owns the booking

Both U1 and U2 have permission to read bookings. To return only the current user’s bookings, look up each booking by both the booking ID supplied by the client and the user ID established by the server.

```ts id=authorization-get-booking
import type { ToolContext } from '@agent-inside/core'
import { createMcpServer } from '@agent-inside/mcp'

const bookings = [{ id: 'B42', userId: 'U1', guests: 2, total: 100 }]

const getBooking = tool({
  description: 'Look up the guest count and total in dollars by booking ID',
  enabled: canRead,
  inputSchema: z.object({ bookingId: z.string() }),
  outputSchema: z.object({ guests: z.int(), total: z.number() }),
  execute({ bookingId }, { context }: ToolContext<Context>) {
    const booking = bookings.find(b => b.id === bookingId && b.userId === context.userId)
    if (!booking) {
      throw new Error('Booking not found')
    }
    return { guests: booking.guests, total: booking.total }
  },
})

const tools = { tables, getBooking }
const server = createMcpServer({ name: 'restaurant', version: '1', tools })
```

<!-- text=authorization-middleware -->
After your app authenticates each request, pass the request and the verified identifier to `handleAuthenticated()`. Accepting the user ID or permissions as tool arguments would let callers impersonate someone else.

```ts id=authorization-authenticated-request
async function handleAuthenticated(request: Request, subject: unknown) {
  const context: Context | undefined = resolveGuest(subject)
  if (!context) {
    return new Response(null, { status: 403 })
  }
  return server.handle(request, { context })
}
```

With `guest-1`, the lookup returns a booking for two guests with a total of $100. With `guest-2`, the same booking ID yields no match, so the caller learns neither the guest count nor the price.

## Protect the MCP server with OAuth

<!-- text=authorization-install -->
Use `protectMcp()` from `@agent-inside/auth` to accept access tokens from external AI applications.

```sh id=authorization-install-auth
npm install @agent-inside/auth
```

### Verify the access token

Implement token verification using your app’s authentication system. This example assumes that your `./auth` module exports a `verifier` object that implements `OAuthTokenVerifier`.

<!-- text=authorization-verifier -->
`verifier.verifyAccessToken(token)` verifies the bearer token’s signature or uses token introspection. It checks that the issuer is trusted and the token hasn’t expired, and rejects invalid tokens. On success it returns the following fields.

<!-- text=authorization-claims -->
| Field | Example value |
| --- | --- |
| `token` | The verified access token |
| `clientId` | The external AI application’s client ID |
| `resource` | The token’s target resource, `new URL('https://example.org/mcp')` |
| `scopes` | The granted scopes, `['booking']` |
| `expiresAt` | The expiration time in Unix seconds |
| `extra` | The verified user identifier in `{ sub: 'guest-1' }` |

Read the resource and scopes from the verification result. If the token lacks an `audience`, reject it. Never fill in the expected URL on the caller’s behalf.

### Identify the authenticated user

<!-- text=authorization-scopes -->
`protectMcp()` checks the token’s target resource and required scopes, then strips the raw token before passing the verification result to the handler. `clientId` identifies the client application. To identify the user, use the value the verifier stored in `extra.sub`.

```ts id=authorization-protect-mcp
import { protectMcp } from '@agent-inside/auth'
import { verifier } from './auth'

const fetch = protectMcp({
  resource: new URL('https://example.org/mcp'),
  issuer: new URL('https://login.example.org/oauth'),
  verifier,
  scopes: ['booking'],
}, async (request, identity) => {
  return handleAuthenticated(request, identity.extra?.sub)
})
```

### Connect to the MCP server

<!-- text=authorization-resource -->
Point your MCP client at the URL you set in `resource`. The client obtains an access token from the authorization server and sends it in the `Authorization` header. Keep the token out of tool arguments, conversation history and model inputs.

In this example, the entire endpoint requires the `booking` scope. To allow availability checks without authentication, expose a separate server at another URL with only `tables` registered.

## Configure the public URL

<!-- text=authorization-paths -->
Route both paths to the handler assigned to `fetch`.

- `/mcp` accepts MCP requests.
- `/.well-known/oauth-protected-resource/mcp` returns metadata about the resource and its authorization server.

<!-- text=authorization-host -->
`protectMcp()` checks the request URL against the public URL. Behind a proxy, reconstruct the request URL using a trusted public origin and preserve the original `Origin` header. Enforce rate limits and input size limits in your app.

## Verify the deployment

Point an MCP client at `https://example.org/mcp` and switch between users. List tools with `tools/list`, then use `tools/call` to pass `{ "bookingId": "B42" }` to `getBooking`.

<!-- text=authorization-checks -->
| Check | Expected result |
| --- | --- |
| Send a GET request to the metadata path | The public resource URL and authorization server URL |
| Omit the token or send a token for a different resource | 401 |
| Send a valid token without the `booking` scope | 403 |
| Send a valid token that maps to no known user | 403 |
| Send an authenticated request with a different origin in the `Origin` header | 403 |
| U1 looks up B42 | Two guests, $100 total |
| U2 looks up B42 | A tool error with no booking details |
| U3 lists tools | Only `tables` appears |

See the [token verification and metadata tests](../../test/auth.mjs).

## Summary

The MCP server passes authenticated user information to tools through `context`. Whether your app authenticates requests directly or accepts OAuth tokens, `getBooking` checks read access and ownership so users can only see their own bookings.
