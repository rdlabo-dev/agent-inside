# MCP API reference (TypeScript)

## What MCP clients can access

The SDK checks [`enabled`](typescript-tools.md#access-control-and-visibility) when listing tools and again before execution. Hidden tools cannot be called by name. The host handles [authorization](../typescript/authorization.md) on every request. A read never calls the storage factory.

When a lookup returns an array, MCP 2026-07-28 clients receive it directly.

### Allow immediate execution

The [tool that updates a booking](../typescript/approval.md#ask-for-approval-before-running-a-tool) requires an approved revision. Only disable approval for handlers that support writes without a revision or proposal ID. For a server where every exposed change can run immediately, set `preview: false` at registration and omit `approve`. Keep the scoped storage factory for write tracking. Clients cannot set this option through tool arguments.

## createMcpServer

| Property | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `name` | string | Yes | — | Server name. |
| `version` | string | Yes | — | Server version. |
| `tools` | Named tool map | Yes | — | Set `enabled` on every tool. |
| `logger` | [Logger](logging.md) | No | None | Record calls and turns. |
| `storage` | Function | When a tool defines `preview` | None | Resolve the current context to [thread storage](../typescript/storage.md). |
| `preview` | Boolean | No | `true` | Host policy for approval. |
| `approve` | Function | Actions with preview | None | Receive a pending proposal including `threadId` and `context`. Return a promise of a boolean. Omit for immediate writes. |

## Handle requests and register tools

For tools that check permissions, include `context` in the second argument to both methods. Authenticate the user on each request to `handle()`. The `register()` method determines which tools to expose at registration time, so register them again when the user or permission scope changes.

| Method | Required argument | Return value |
| --- | --- | --- |
| `handle(request, { context })` | Fetch `request` | `Promise<Response>` |
| `register(server, { context })` | Existing MCP `server` | The registered `McpServer` |

- [TypeScript reference](@agent-inside.mcp.md#createmcpserver)
- [Registration tests](../../test/mcp-read.mjs)
