# Connect an MCP client · TypeScript

## Start a local server

Use the [local server from Quick Start](README.md#3-expose-the-tool-over-mcp) with steps 1 and 3 only.

Append this to `restaurant.mts`.

```ts
import { serve } from '@hono/node-server'

serve({ hostname: '127.0.0.1', port: 8000, fetch: request => server.handle(request) })
```

```sh
npm install @hono/node-server
node restaurant.mts
```

## Call the tool

Connect a Streamable HTTP client to `http://127.0.0.1:8000/mcp`. List tools and call `tables` with `{"guests": 4}`. Expect `19:00` and `20:00`. Try six guests and only `20:00` remains.

The lookup is public. For private tools, [authenticate the caller](../guides/authorization.md) and [check access](tools.md#check-access-with-enabled-and-context) on every request.

## Add tools to an existing server

Register the public lookup on your existing `McpServer` before connecting the transport. The host handles authentication, rate limits, origin checks, resources and prompts.

```ts
server.register(existingMcpServer)
```

Use one registration per authorized scope. Registration selects visible tools and each call rechecks access. Rebuild on scope changes. Choose names distinct from the host's native tools. For actions, the storage factory receives that same trusted context.

## Approve a change in the host

Register the [booking action](approval.md#define-an-action) with your app’s storage factory and confirmation dialog.

```ts
import { createMcpServer } from '@agent-inside/mcp'
import { updateBooking } from './booking'
import { storageFor } from './database'
import { confirmBookingChange } from './mcp-ui'

const version = 'booking-v1'
const server = createMcpServer({
  name: 'venue', tools: { updateBooking }, version,
  storage: storageFor,
  async approve({ context, ...offer }) {
    return confirmBookingChange(offer, context)
  },
})
```

Pass the guest’s booking service as `context` to `server.handle` on every request.

### Collect a decision for the displayed offer

Authenticate each request and select storage for that guest and booking. Record the tool ID, version, thread ID and displayed action ID before opening the dialog. Return a boolean from `approve` only after the guest accepts or declines.

### Request a new decision when the price changes

If the total changes from $200 to $220, the SDK leaves the booking unchanged and returns a tool error directing the client to the app. It calls `approve` only once per request. Reopen the saved thread and show the guest the new offer with its new action ID.

### Recover a lost reply

Reuse the server’s action, version and storage scope for the authenticated guest and booking. After a disconnect, do not repeat `tools/call`. Reopen the saved thread with the same configuration and the owner's fresh context.

```ts
const access = { context, storage: storageFor(context), version }
const result = await updateBooking.restore(threadId, access)
```

If the offer is pending, show it again. On explicit approval, use `await updateBooking({ actionId: result.actionId, action: 'approve', ...access })`. If the outcome is uncertain, [check the original operation](../guides/recovery.md#restore-the-operation).

[MCP server options and access rules](../reference/typescript-mcp.md)
