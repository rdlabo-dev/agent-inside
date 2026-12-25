# MCP server and client (TypeScript)

## Start a local server

Expose the `tables` function from the [quick start](../typescript/README.md#3-expose-the-tool-over-mcp) on a local MCP server and call it directly from a client. You can try this without a model or API key.

If you already created `server` in the quick start, skip to [accepting local requests](#accept-local-requests). To start in a new file, use the packages and code below.

```sh
npm install @agent-inside/core @agent-inside/mcp zod
```

```ts
import { createMcpServer } from '@agent-inside/mcp'
import { tool } from '@agent-inside/core'
import { z } from 'zod'

const tables = tool({
  description: 'Check table availability tonight',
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

### Accept local requests

Install `@hono/node-server` to receive HTTP requests in Node.js.

```sh
npm install @hono/node-server
```

```ts
import { serve } from '@hono/node-server'

serve({ hostname: '127.0.0.1', port: 8000, fetch: request => server.handle(request) })
```

Save the file as `server.ts`. Use a version of Node.js that can run TypeScript directly and run `node server.ts`. The server listens locally on port 8000.

## Call the tool

Connect to `http://127.0.0.1:8000/mcp` with an MCP client that supports Streamable HTTP. Check that `tools/list` includes `tables`, then try these inputs with `tools/call`.

| Arguments | Available times |
| --- | --- |
| `{"guests": 4}` | `["19:00", "20:00"]` |
| `{"guests": 6}` | `["20:00"]` |
| `{"guests": 7}` | `[]` |

The table shows the array of available times. If your client displays a response like `{ "result": [...] }`, check the `result` field.

For private data, [check access](../typescript/tools.md#3-control-access-with-enabled) on every request.

## Add tools to an existing server

If you already run an MCP server, call `server.register()` with your existing `McpServer` instance, here named `existingMcpServer`, before opening the connection. The host manages authentication, rate limits, origin checks, resources, and prompts.

```ts
server.register(existingMcpServer)
```

Register tools separately for each authorization scope. Registration determines which tools appear, and each call rechecks permissions. Register again when the scope changes. Choose names that do not conflict with the host's built-in tools. The storage factory for actions receives the same trusted context.

## Authenticate requests

On a private server, [configure OAuth to verify the caller](../typescript/authorization.md#protect-the-mcp-server-with-oauth) and have the booking service check ownership.

## Approve changes in the host

For [a tool that requires approval](../typescript/approval.md#request-approval-over-mcp), the host records these values for the user and booking before opening the confirmation screen.

| Value to record | How to use it if the response never arrives |
| --- | --- |
| `toolId` and the server's `version` | Restore the operation using the original tool contract |
| `threadId` | Retrieve the original operation from storage scoped to the user and booking |
| `actionId` | Match the execution result to the proposal shown to the user |

### Recover a missed response

Resending `tools/call` could create another proposal for the same booking. Verify the user's identity and access to the booking again, then restore the original operation using the recorded thread ID.

- If approval is pending, [open the latest proposal and ask for a decision](../typescript/approval.md#request-approval-again-when-the-terms-change).
- If the operation ran, verify the proposal ID and display the matching receipt.
- If the outcome is unknown or the IDs differ, hold off on retrying and query the booking service with the original proposal ID.

[MCP server properties and access rules](../reference/typescript-mcp.md)
