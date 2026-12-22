# MCP Server · TypeScript

Expose a read tool to an MCP client. The client runs its own loop, so the server needs no model.

```sh
npm install @agent-inside/mcp@0.3.0
```

## createMcpServer

Reuse your public `tables` tool or copy the imports and `tables` definition from [lookup.mjs](README.md#read) into `server.mjs`. The lookup example also needs `zod@^4.5.4`. Skip the demo call and add the code below. MCP registration requires an explicit `enabled` value.

```ts
import { createMcpServer } from '@agent-inside/mcp'

const server = createMcpServer({ name: 'restaurant', version: '1', tools: { tables } })
```

### async server.handle()

In an existing Hono app, route the public lookup to the Fetch handler.

```ts
app.all('/mcp', c => server.handle(c.req.raw))
```

For private tools, pass `server.handle(c.req.raw, { context })` with the authenticated caller's permissions. See [MCP authorization](../guides/authorization.md) for caller verification.

### What the client sees

A client listing tools sees `tables` with an integer `guests` argument. With the sample lookup, a call with `{"guests": 6}` returns one time, `20:00`. A client negotiating MCP 2026-07-28 receives `["20:00"]` as structured content. Legacy clients receive `{"result":["20:00"]}`.

## Add tools to an existing server

Register before connecting the transport. The host handles authentication, rate limits, origin checks, resources and prompts.

```ts
server.register(existingMcpServer)
```

For private tools, pass `{ context }` as the second argument and use one SDK server per authorized scope. Registration selects visible tools and each call rechecks access. Rebuild on scope changes. Choose names distinct from the host's native tools.

## Approve a change in the host

Use the same [booking tools](approval.md#define-an-action), storage and version for MCP and recovery. Have the confirmation UI record the thread ID before it waits for the authenticated user.

```ts
const tools = bookingTools
const version = 'booking-v1'
const server = createMcpServer({
  name: 'venue', tools, storage, version,
  async approve({ threadId, actionId, context, ...interrupt }) {
    return await confirmInApp(context, threadId, actionId, interrupt)
  },
})
```

### Recover a lost reply

After a disconnect, do not repeat `tools/call`. Reopen the saved thread with the same configuration and the owner's fresh context.

```ts
import { createAgent } from '@agent-inside/core'

const actions = createAgent({ tools, storage, version })
const result = await actions.thread({ id: threadId }).restore({ context })
```

If the offer is pending, show it again. If the outcome is uncertain, [check the original operation](../guides/recovery.md#restore-the-operation).

[TypeScript reference](../reference/@agent-inside.mcp.md#createmcpserver) · [Registration tests](../../test/mcp-read.mjs)
