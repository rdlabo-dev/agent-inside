# MCP Server · TypeScript

An MCP server makes your [tools](tools.md) available to external clients. The app still controls access and executes each operation. The MCP client runs its own loop, so you need no model or API key.

<a id="serve-a-public-lookup"></a>

## Expose a booking lookup

A guest asks an MCP client about booking B42. Your app supplies the `getBooking` tool, a function that authenticates each request and a storage factory for the authenticated guest. The `@agent-inside/mcp` package handles the protocol in your existing Fetch route.

```ts
import { createMcpServer } from '@agent-inside/mcp'
import { getBooking } from './booking'
import { authenticatedGuest } from './auth'
import { storageFor } from './database'

const server = createMcpServer({
  name: 'restaurant',
  version: '1',
  tools: { getBooking },
  storage: storageFor,
})

export async function handleMcp(request: Request) {
  const context = await authenticatedGuest(request)
  return server.handle(request, { context })
}
```

### What the client sees

The client calls `getBooking` with `{"bookingId":"B42"}`. For a booking for two guests at $50 each, the structured result is `{"guests":2,"total":100}`. For a tool returning an array, MCP 2026-07-28 supports the array directly. Legacy clients receive it under `result`.

## Share permissions across callers

### Resolve the guest on every request

`authenticatedGuest` verifies the caller before `server.handle` receives the request and trusted context. The booking service must restrict its lookup to bookings the caller may see. The storage factory selects a store for that same scope. A read never calls the factory. An action uses it to save the offer and outcome.

### Check access with `enabled`

MCP requires an explicit `enabled` setting on every tool. When it returns false, the server omits the tool from `tools/list` and refuses a direct `tools/call`. Use `enabled: true` for public data. The host handles [authorization](../guides/authorization.md) on every request.

## Add tools to an existing server

Register before connecting the transport. The host handles authentication, rate limits, origin checks, resources and prompts.

```ts
server.register(existingMcpServer, { context })
```

Use one registration per authorized scope. Registration selects visible tools and each call rechecks access. Rebuild on scope changes. Choose names distinct from the host's native tools. For actions, the storage factory receives that same trusted context.

## Approve a change in the host

### Collect a decision for the displayed offer

Import the [action you defined](approval.md#define-an-action) and the adapters from your own project. Your storage factory scopes each request to the authenticated guest and booking. Your confirmation UI records the tool ID, version, thread ID and displayed action ID before asking the guest. It returns a boolean only after an explicit decision.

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

### Request a new decision when the price changes

If the terms change during approval, MCP asks the user to review the updated terms in the app.
The original decision cannot authorize the new offer. The SDK calls the approval callback only once per request.
Reopen the saved thread as shown below, display the latest offer, and ask for a new decision
using its new action ID. Do not repeat `tools/call`.

### Recover a lost reply

Reuse the server’s action, version and storage scope for the authenticated guest and booking. After a disconnect, do not repeat `tools/call`. Reopen the saved thread with the same configuration and the owner's fresh context.

```ts
const access = { context, storage: storageFor(context), version }
const result = await updateBooking.restore(threadId, access)
```

If the offer is pending, show it again. On explicit approval, use `await updateBooking({ actionId: result.actionId, action: 'approve', ...access })`. If the outcome is uncertain, [check the original operation](../guides/recovery.md#restore-the-operation).

### Allow immediate execution

The booking action above requires an approved revision. Use this option only with handlers that support writes without a revision or action ID. For a server where every exposed change can run immediately, set `preview: false` at registration and omit `approve`. Keep the scoped storage factory for write tracking. Clients cannot set this option through tool arguments.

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
