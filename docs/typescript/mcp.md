# MCP Server · TypeScript

The [Quick Start](README.md#3-expose-the-tool-over-mcp) exposes a price quote. To let an MCP client request a booking change, your app must also identify the guest, keep the offer in scoped storage and collect the guest’s decision. The client supplies the tool arguments. The host controls approval.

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

### Allow immediate execution

The booking action above requires an approved revision. Use this option only with handlers that support writes without a revision or action ID. For a server where every exposed change can run immediately, set `preview: false` at registration and omit `approve`. Keep the scoped storage factory for write tracking. Clients cannot set this option through tool arguments.

## Add tools to an existing server

Register before connecting the transport. The host handles authentication, rate limits, origin checks, resources and prompts.

```ts
server.register(existingMcpServer, { context })
```

Use one registration per authorized scope. Registration selects visible tools and each call rechecks access. Rebuild on scope changes. Choose names distinct from the host's native tools. For actions, the storage factory receives that same trusted context.

## What MCP clients can access

The SDK checks [`enabled`](tools.md#how-access-differs-by-caller) when listing tools and again before execution. Hidden tools cannot be called by name. The host handles [authorization](../guides/authorization.md) on every request. A read never calls the storage factory.

For lookups that return an array, MCP 2026-07-28 clients receive the array directly. Legacy clients receive it under `result`.

## API reference

### createMcpServer

| Property | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `name` | string | Yes | — | Server name. |
| `version` | string | Yes | — | Server version. |
| `tools` | Named tool map | Yes | — | Set `enabled` on every tool. |
| `logger` | [Logger](../guides/context.md#observing-calls) | No | None | Record calls and turns. |
| `storage` | Function | Actions | None | Map current context to [thread storage](storage.md). |
| `preview` | Boolean | No | `true` | Host policy for approval. |
| `approve` | Function | Actions with preview | None | Receive a pending offer including `threadId` and `context`. Return a promise of a boolean. Omit for immediate writes. |

### Handle requests and register tools

Supply `context` when required by the tools.

| Method | Required argument | Returns |
| --- | --- | --- |
| `handle(request, { context })` | Fetch `request` | `Promise<Response>` |
| `register(server, { context })` | Existing MCP `server` | The registered `McpServer` |

[TypeScript reference](../reference/@agent-inside.mcp.md#createmcpserver) · [Registration tests](../../test/mcp-read.mjs)
