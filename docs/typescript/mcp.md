# Share tools between chat and MCP

[Compare chat and MCP offline](../README.md#compare-chat-and-mcp-offline)
before connecting a server. Both should return `7 pm or 8 pm` for four guests.
The external assistant supplies its own model. Your app serves the same
`tables` lookup over Streamable HTTP. See the [MCP package](../../sdk/typescript/mcp/README.md).

Each MCP server instance allows 100 visible tool calls per rolling second by default.
Set `maxCallsPerSecond` to a positive integer for local capacity. Enforce shared quotas across instances at the gateway.

## Share a lookup

In `first.mjs`, add `enabled: true` inside `tables: tool({ ... })` for this public venue. Chat alone needs no MCP grant. Add `outputSchema: z.array(z.string())` to publish the return schema.

Import `tools` from [first.mjs](README.md#ask-about-a-table). This skips
chat and model setup. The checkout already includes MCP. In an app using
published packages, install `@agent-inside/mcp` at the exact version of
`@agent-inside/core`. The route below uses your Hono app and authentication
middleware.

```ts
import { createMcpServer } from '@agent-inside/mcp';
import { tools } from './first.mjs';

const mcp = createMcpServer({ name: 'restaurant', version: '1.0.0', tools });
// In a Hono app with your authentication middleware
app.all('/mcp', requireMcpAuth, (c) => {
  return mcp.handle(c.req.raw, { context: c.get('principal') });
});
```

Call `tables` with `{"guests":4}` and expect 7 pm and 8 pm. With six guests,
expect only 8 pm. Check the output schema in `tools/list`. Older clients
receive the array under `structuredContent.result` instead of directly in
`structuredContent`.

## Share a permission rule

The first lookup uses `enabled: true` for a single public venue. For private tables,
set `enabled: (user: VenueUser) => user.canViewTables` on the shared tool and
pass the authenticated user to both chat and MCP. Bind the lookup to the
[caller's venue](../../sdk/typescript/mcp/README.md#supply-a-service-per-request).

Use the same `enabled` predicate in chat and MCP. Pass trusted context from
your middleware and keep venue ownership checks in the service. For bearer
tokens, [apply effective OAuth scopes](../../sdk/typescript/auth/README.md#connect-an-existing-issuer)
when building the caller’s context.

## Check what the caller can see

With the [private lookup](tools.md#offer-a-tool-only-when-it-is-available),
verify that `tools/list` includes `tables` and the call succeeds. Revoke access, then
repeat both requests. The tool should disappear and the call should fail
before reaching the venue.

A disabled tool is hidden from discovery and cannot be called directly. Return
only public fields. An action’s [opt-in preview](tools.md#ask-what-would-change)
is available only in chat. To offer a quote over MCP, register a read with
its own `enabled` check and reuse the action’s pricing function. A caller
with quote access alone should see the read in `tools/list` and be unable
to invoke the action through `tools/call`.

To [limit booking changes across chat and MCP](../architecture.md#account-for-usage-across-requests),
check the allowance in the booking service. MCP clients run their own models.

## Offer a change

Reuse the [booking action](tools.md#ask-what-would-change) with a preview.
The host must [collect and consume approval](../../sdk/typescript/mcp/README.md#host-approval)
even when chat allows immediate execution. Without `consumeApproval`,
the server hides actions.

```ts
return mcp.handle(request, {
  context,
  async consumeApproval({ key, preview }) {
    return approvals.consumeOnce({
      tenantId: principal.tenantId,
      userId: principal.userId,
      key, preview,
    });
  },
});
```

The SDK computes `key` from the server version, tool name, normalized input and
complete preview. Bind it to the authenticated user and selected booking.
Keep the pending preview in the app and return `undefined` while waiting.
After the person approves, repeat the call. Atomically consume an unexpired
decision for this user, tenant, operation version, input and complete preview.
Return its business idempotency key only on an exact match. If the price
changes, require a new decision. Keep the key out of tool arguments.

## Resources and prompts

Use the [MCP SDK callbacks](../../sdk/typescript/mcp/README.md#resources-prompts-and-completion)
for resources, prompts and completion. Check access in each callback.
A grant for a tool alone cannot authorize a resource read.
