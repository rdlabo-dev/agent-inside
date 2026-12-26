# MCP API reference (TypeScript)

## What MCP clients can access

The SDK checks [`enabled`](typescript-tools.md#access-control-and-visibility) when listing tools and again before execution. Hidden tools cannot be called by name. The host handles [authorization](../typescript/authorization.md) on every request. A read never calls the storage factory.

When a lookup returns an array, MCP 2026-07-28 clients receive it directly.

### Allow immediate execution

The [tool that updates a booking](../typescript/approval.md#ask-for-approval-before-running-a-tool) requires an approved revision. Only disable approval for handlers that support writes without a revision. The host can use the managed `actionId` for receipt lookup. MCP clients do not receive this ID. For a server where every exposed change can run immediately, set `preview: false` at registration and omit `approve`. Keep the scoped storage factory for write tracking. Clients cannot set this option through tool arguments.

## createMcpServer

| Property | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `name` | string | Yes | — | Server name. |
| `version` | string | Yes | — | Server version. |
| `title` | string | No | — | Display name for the server. |
| `description` | string | No | — | Describe what the server provides. |
| `icons` | List of `Icon` | No | — | Each icon requires `src` and can include `mimeType`, `sizes` and `theme`. |
| `websiteUrl` | string | No | — | Server website, exposed as `websiteUrl`. |
| `tools` | Named tool map | Yes | — | Set `enabled` on every tool. |
| `instructions` | string | No | — | Tell clients how to use this server. |
| `toolOptions` | Map by tool name | No | — | Customize how a client sees a tool and how it requests input. |
| `configure` | Function | No | — | Register resources, prompts and completions on the official `McpServer`. |
| `extensions` | List | No | — | Install extensions from the official SDK. |
| `subscriptions` | Event bus | No | — | Publish changes to listening clients through a shared bus. |
| `cacheHints` | Map by method | No | — | Set freshness and sharing hints for cacheable results. |
| `requestStateKey` | `Uint8Array` or string | No | Random per server instance | Share a secret across replicas that handle the same input request. |
| `streaming` | Boolean | No | `false` | Set to `true` to allow intermediate notifications over SSE on MCP 2026-07-28. Simple calls may return JSON. The default sends only the final result. Subscription streams always use SSE. |
| `logger` | [Logger](logging.md) | No | None | Record calls and turns. |
| `storage` | Function | When a tool defines `preview` | None | Resolve the current context to [thread storage](../typescript/storage.md). |
| `preview` | Boolean | No | `true` | Host policy for approval. |
| `approve` | Function | Actions with preview | None | Receive a pending proposal including `threadId` and `context`. Return a boolean directly or asynchronously. Omit for immediate writes. |

The fields from `name` through `websiteUrl` identify the server. MCP 2026-07-28 clients receive them in `_meta["io.modelcontextprotocol/serverInfo"]`. Clients using the earlier initialization handshake receive `serverInfo` in the `initialize` result.

A client that [skips discovery](https://modelcontextprotocol.io/specification/2026-07-28/basic/lifecycle) when pinning a protocol version needs cached server capabilities and instructions or a `server/discover` request to retrieve them. The server identity in response metadata does not include them.

## Customize a tool for MCP

Pass `toolOptions` alongside `tools`. Use the registered name as the key.

```ts
const toolOptions = {
  tables: {
    title: 'Available tables',
    annotations: { openWorldHint: false },
  },
}
```

- `title`, `icons`, `annotations` and `_meta` describe the tool in `tools/list`. Agent Inside derives `readOnlyHint` from the tool and rejects conflicting values. Annotations never grant access.
- `requestInput` receives the official SDK’s `mcpReq` before execution. Return an `InputRequiredResult` to request roots, sampling or elicitation. Return `undefined` to proceed. Treat replies and echoed state as untrusted. Only the host’s `approve` callback can approve a pending change.
- `content` receives a copy of the validated result. Return MCP content blocks such as text, images, audio, resource links or embedded resources. The original result remains available as `structuredContent`. If rendering throws, the client receives the default JSON text and the result of the operation.

## Protect request state

For [multi-round requests](https://modelcontextprotocol.io/specification/2026-07-28/basic/patterns/mrtr) that reach the handler through `handle()`, Agent Inside automatically signs outgoing `requestState` and verifies it on return. In `requestInput`, read the verified value with `req.requestState()`. Clients can read signed state, so keep secrets out of it. Recheck the caller’s identity and access on every round.

State expires after 10 minutes. A changed value, target or argument results in `-32602` before the tool runs. To continue across restarts or replicas, use the same server name and supply the same secret in `requestStateKey` (at least 32 random bytes). The two SDKs use different wire formats, so route all rounds to the same language.

Two paths bypass this automatic protection.

- `register()` adds tools to the host’s `McpServer` without installing request state protection. The host must configure `requestState.verify` and sign outgoing state with the matching codec. Setting `requestStateKey` on `createMcpServer()` has no effect on the host’s server.
- Extension middleware registered with `ctx.use()` runs before verification. If it returns a response without calling `next()`, the extension must verify any incoming `requestState` it uses and sign any state it returns.

## Add server capabilities

The SDK calls `configure` on each new server created by `handle()` and when calling `register()`. Register only capabilities the caller may access. The `enabled` checks on Agent Inside tools do not apply to resources or prompts you register yourself.

Use `configure` for the official high-level `McpServer` registration methods. Extensions can also register native tools through `ctx.mcp.registerTool()`. Apply access checks to those tools yourself.

For change notifications, pass an instance of `InMemoryServerEventBus` to `subscriptions` and publish events on that instance. Scope the bus to callers who may see the same events. Keep caller-specific results private when setting `cacheHints`.

The HTTP adapter acknowledges only supported notification types requested by the client. Legacy connections do not advertise subscriptions or receive cache hints.

See the [protocol tests](../../test/protocol.mjs) for a menu resource, a prompt, argument completion and a subscription.

## Handle requests and register tools

For tools that check permissions, include `context` in the second argument to both methods. Authenticate the user on each request to `handle()`. The `register()` method determines which tools to expose at registration time, so register them again when the user or permission scope changes.

| Method | Required argument | Return value |
| --- | --- | --- |
| `handle(request, { context })` | Fetch `request` | `Promise<Response>` |
| `register(server, { context })` | Existing MCP `server` | The registered `McpServer` |

Additional input requires MCP 2026-07-28 or later for both `handle()` and `register()`. If `requestInput` requests input from a legacy client, the tool returns `isError: true` without contacting the client or executing the tool. Modern clients missing the requested capability receive JSON-RPC error `-32021`.

- [TypeScript reference](@agent-inside.mcp.md#createmcpserver)
- [Registration tests](../../test/mcp-read.mjs)
