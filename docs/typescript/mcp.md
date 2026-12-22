# MCP Server · TypeScript

Expose [enabled tools](README.md#context-and-permissions) to an MCP client. The client runs its own loop. The server needs no model.

`npm install @agent-inside/mcp@0.3.0`

## createMcpServer

For a public `tables` tool from your app, mount `server.handle` as a Fetch handler.

```ts
import { createMcpServer } from '@agent-inside/mcp'

const server = createMcpServer({ name: 'restaurant', version: '1', tools: { tables } })
```

[Authenticate requests](../guides/authorization.md#typescript) and supply fresh context with `server.handle(request, { context })` for private tools.

## Add tools to an existing server

Register before connecting a transport. The host owns authentication, rate limiting, origin checks and any resources or prompts.

Call `server.register(existingMcpServer, { context })` on the adapter returned by `createMcpServer`. Use one SDK server per authorized scope. Visible tools are selected at registration and access is checked again on use. Rebuild on scope changes. Use unique names alongside native tools.

See [the registration tests](../../test/mcp-read.mjs).

## Approve a change in the host

Record the thread ID before asking the user. Share the [booking tools](drafts.md#from-a-question-to-a-confirmed-change), storage and version with the agent that recovers changes.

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

After a disconnect, avoid a second tool call. To recover, call `await createAgent({ tools, storage, version }).thread({ id: threadId }).restore({ context })` with the same authorized owner.

[Host approval and recovery](../concepts/approval.md#mcp) · [TypeScript reference](../api/@agent-inside.mcp.md#createmcpserver)
