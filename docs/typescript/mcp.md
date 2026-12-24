# MCP Server · TypeScript

An MCP server makes your [tools](tools.md) available to external clients. The app still controls access and executes each operation. The MCP client runs its own loop, so you need no model or API key.

```sh
npm install @agent-inside/core @agent-inside/mcp zod @hono/node-server
```

## Serve a public lookup

Start with the [table lookup](agent.md#ask-about-available-tables). Register only the tools this client may use. A guest count of four returns two times. Six guests can only book at 20:00.

Save this as `server.mts`. MCP requires an explicit `enabled` setting.

```ts
import { tool } from '@agent-inside/core'
import { createMcpServer } from '@agent-inside/mcp'
import { serve } from '@hono/node-server'
import { z } from 'zod'

const tables = tool({
  enabled: true,
  description: 'Find tables tonight',
  inputSchema: z.object({ guests: z.int().positive() }),
  outputSchema: z.array(z.string()),
  execute: ({ guests }) => guests <= 4 ? ['19:00', '20:00'] : ['20:00'],
})

const server = createMcpServer({ name: 'restaurant', version: '1', tools: { tables } })
serve({
  hostname: '127.0.0.1', port: 8000,
  fetch: request => new URL(request.url).pathname === '/mcp'
    ? server.handle(request) : new Response(null, { status: 404 }),
})
```

```sh
node server.mts
```

### What the client sees

In another terminal, call `tables` for six guests. Expect only `20:00`.

```sh
curl -sS http://127.0.0.1:8000/mcp \
  -H 'Content-Type: application/json' -H 'Accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"tables","arguments":{"guests":6}}}'
```

In a Streamable HTTP client, connect to `http://127.0.0.1:8000/mcp` and list tools. MCP 2026-07-28 returns `["20:00"]` as structured content for this call. Legacy clients and the request above receive `{"result":["20:00"]}`.

### async server.handle()

In an existing Hono app, replace `serve(...)` with `app.all('/mcp', c => server.handle(c.req.raw))`.

## Share permissions across callers

### Resolve the guest on every request

In your TypeScript app, reuse `tool`, `z` and `createMcpServer` from above. The chat call uses your configured model and may incur charges. The sample guest can read the 19:00 booking. In your app, derive the guest from the [authenticated request](../guides/authorization.md) and check access again in the service.

```ts
import { createAgent } from '@agent-inside/core'

type Guest = { canView: boolean; time: string }
const booking = tool({
  enabled: (guest: Guest) => guest.canView,
  description: 'Read my booking time',
  inputSchema: z.object({}),
  outputSchema: z.string(),
  execute: (_, { context }) => context.time,
})

const tools = { booking }
const guest = { canView: true, time: '19:00' }
const time = await booking({}, { context: guest })

const agent = createAgent({ model, tools })
const reply = await agent.run('When is my booking?', { context: guest })

const privateServer = createMcpServer({ name: 'venue', version: '1', tools })
function handle(request: Request, guest: Guest) {
  return privateServer.handle(request, { context: guest })
}
```

Pass the current guest to `handle` on every MCP request.

### Verify denied access

Set `canView` to `false` for the test guest. The direct call fails and the tool is hidden from chat and MCP. Check the client’s tool list again with access restored.

## Add tools to an existing server

Register before connecting the transport. The host handles authentication, rate limits, origin checks, resources and prompts.

```ts
server.register(existingMcpServer)
```

For private tools, pass `{ context }` as the second argument and use one registration per authorized scope. Registration selects visible tools and each call rechecks access. Rebuild on scope changes. Choose names distinct from the host's native tools. For actions, the storage factory receives that same trusted context.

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
Reopen the saved thread as shown below, display the latest offer, and [ask for a new decision](approval.md)
using its new action ID. Do not repeat `tools/call`.

### Recover a lost reply

Use the action and storage factory [imported above](#approve-a-change-in-the-host). Scope the MCP server’s storage to the authenticated owner and resource. Use the same scope for recovery. After a disconnect, do not repeat `tools/call`. Reopen the saved thread with the same configuration and the owner's fresh context.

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
