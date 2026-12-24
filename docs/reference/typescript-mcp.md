# MCP API reference · TypeScript

## What MCP clients can access

The SDK checks [`enabled`](typescript-tools.md#how-access-differs-by-caller) when listing tools and again before execution. Hidden tools cannot be called by name. The host handles [authorization](../guides/authorization.md) on every request. A read never calls the storage factory.

For lookups that return an array, MCP 2026-07-28 clients receive the array directly. Legacy clients receive it under `result`.

### Allow immediate execution

The [booking action](../typescript/approval.md#define-an-action) requires an approved revision. Use this option only with handlers that support writes without a revision or action ID. For a server where every exposed change can run immediately, set `preview: false` at registration and omit `approve`. Keep the scoped storage factory for write tracking. Clients cannot set this option through tool arguments.

## createMcpServer

| Property | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `name` | string | Yes | — | Server name. |
| `version` | string | Yes | — | Server version. |
| `tools` | Named tool map | Yes | — | Set `enabled` on every tool. |
| `logger` | [Logger](../guides/context.md#observing-calls) | No | None | Record calls and turns. |
| `storage` | Function | Actions | None | Map current context to [thread storage](../typescript/storage.md). |
| `preview` | Boolean | No | `true` | Host policy for approval. |
| `approve` | Function | Actions with preview | None | Receive a pending offer including `threadId` and `context`. Return a promise of a boolean. Omit for immediate writes. |

## Handle requests and register tools

Supply `context` when required by the tools.

| Method | Required argument | Returns |
| --- | --- | --- |
| `handle(request, { context })` | Fetch `request` | `Promise<Response>` |
| `register(server, { context })` | Existing MCP `server` | The registered `McpServer` |

[TypeScript reference](../reference/@agent-inside.mcp.md#createmcpserver) · [Registration tests](../../test/mcp-read.mjs)
