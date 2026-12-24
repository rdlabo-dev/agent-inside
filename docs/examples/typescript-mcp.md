# MCP server and client · TypeScript

## Start a local server

Run this public lookup locally without a model or API key.

```sh
npm install @agent-inside/core @agent-inside/mcp zod
```

```ts
import { createMcpServer } from '@agent-inside/mcp'
import { tool } from '@agent-inside/core'
import { z } from 'zod'

const tables = tool({
  description: 'Find tables tonight',
  enabled: true,
  inputSchema: z.object({ guests: z.int().positive() }),
  outputSchema: z.array(z.string()),
  execute: ({ guests }) => guests > 6 ? [] : guests <= 4 ? ['19:00', '20:00'] : ['20:00'],
})

const server = createMcpServer({
  name: 'restaurant',
  version: '1',
  tools: { tables },
})
```

```sh
npm install @hono/node-server
```

```ts
import { serve } from '@hono/node-server'

serve({ hostname: '127.0.0.1', port: 8000, fetch: request => server.handle(request) })
```

## Call the tool

Connect a Streamable HTTP client to `http://127.0.0.1:8000/mcp`. List tools and call `tables` with `{"guests": 4}`. Expect `19:00` and `20:00`. Try six guests and only `20:00` remains.

For private data, [check access](../typescript/tools.md#check-access-with-enabled-and-context) on every request.

## Add tools to an existing server

Register the public lookup on your existing `McpServer` before connecting the transport. The host handles authentication, rate limits, origin checks, resources and prompts.

```ts
server.register(existingMcpServer)
```

Use one registration per authorized scope. Registration selects visible tools and each call rechecks access. Rebuild on scope changes. Choose names distinct from the host's native tools. For actions, the storage factory receives that same trusted context.

## Authenticate requests

For a private server, [configure OAuth and verify the caller](../guides/authorization.md#typescript). Check booking ownership in your service.

## Approve a change in the host

[Register the booking action and collect a decision](../typescript/approval.md#request-approval-over-mcp). Save the server version and thread ID before displaying the offer.

### Recover a lost reply

Reuse the server’s action, version and storage scope for the authenticated guest and booking. After a disconnect, do not repeat `tools/call`. Reopen the saved thread with the same configuration and the owner's fresh context.

```ts
const access = { context, storage: storageFor(context), version }
const result = await updateBooking.restore(threadId, access)
```

If the offer is pending, show it again. On explicit approval, use `await updateBooking({ actionId: result.actionId, action: 'approve', ...access })`. If the outcome is uncertain, [check the original operation](../guides/recovery.md#restore-the-operation).

[MCP server options and access rules](../reference/typescript-mcp.md)
