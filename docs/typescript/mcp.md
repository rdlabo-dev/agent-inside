# MCP Server · TypeScript

An MCP client can discover and call the [`tables` tool](README.md#read) without going through your chat agent. The client runs its own loop. The server needs no model.

```sh
npm install @agent-inside/mcp@0.3.0
```

## createMcpServer

Pass the tools you want to expose. The public `tables` lookup has [`enabled`](README.md#context-and-permissions) set explicitly.

```ts
import { createMcpServer } from '@agent-inside/mcp'

const server = createMcpServer({ name: 'restaurant', version: '1', tools: { tables } })
```

### async server.handle()

Mount `server.handle` on your MCP route. For private tools, pass the authenticated caller’s context on each request.

```ts
return server.handle(request, { context })
```

See [MCP authorization](../guides/authorization.md) for caller verification.

### What the client sees

A client listing tools sees `tables` with an integer `guests` argument. With the sample lookup, a call with `{"guests": 6}` returns one time, `20:00`. A client negotiating MCP 2026-07-28 receives `["20:00"]` as structured content. Legacy clients receive `{"result":["20:00"]}`.

## Add tools to an existing server

Register before connecting the transport. The host handles authentication, rate limits, origin checks, resources and prompts.

```ts
server.register(existingMcpServer, { context })
```

Use one SDK server per authorized scope. Registration selects visible tools and each call rechecks access. Rebuild on scope changes. Choose names distinct from the host's native tools.

[Registration tests](../../test/mcp-read.mjs)

## Approve a change in the host

Use the same [booking tools](drafts.md#from-a-question-to-a-confirmed-change), storage and version for MCP and recovery. Have the confirmation UI record the thread ID before it waits for the authenticated user.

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

If the client disconnects, reopen that thread for the same owner. A new tool call would create another offer.

```ts
const actions = createAgent({ tools, storage, version })
await actions.thread({ id: threadId }).restore({ context })
```

[Host approval and recovery](../concepts/approval.md#mcp) · [TypeScript reference](../api/@agent-inside.mcp.md#createmcpserver)
