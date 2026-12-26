# MCP API reference (Python)

## What MCP clients can access

The SDK checks [`enabled`](python-tools.md#check-access-with-enabled-and-context) when listing tools and again before execution. Hidden tools cannot be called by name. The host handles [authorization](../python/authorization.md) on every request. A read never calls the storage factory.

When a lookup returns an array, MCP 2026-07-28 clients receive it directly.

### Allow immediate execution

The [tool that updates a booking](../python/approval.md#ask-for-approval-before-running-a-tool) requires an approved revision. Only disable approval for handlers that support writes without a revision. The host can use the managed `action_id` for receipt lookup. MCP clients do not receive this ID. For a server where every exposed change can run immediately, set `preview=False` at registration and omit `approve`. Keep the scoped storage factory for write tracking. Clients cannot set this option through tool arguments.

## create_mcp_server

| Parameter | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `name` | string | Yes | — | Server name. |
| `version` | string | Yes | — | Server version. |
| `title` | string | No | — | Display name for the server. |
| `description` | string | No | — | Describe what the server provides. |
| `icons` | List of `mcp.types.Icon` | No | — | Each icon requires `src` and can include `mimeType`, `sizes` and `theme`. |
| `website_url` | string | No | — | Server website, exposed as `websiteUrl`. |
| `tools` | Sequence of tools | Yes | — | Set `enabled` on every tool. |
| `instructions` | string | No | — | Tell clients how to use this server. |
| `tool_options` | Map by tool name | No | — | Customize how a client sees a tool and how it requests input. |
| `configure` | Function | No | — | Register resources, prompts and completions on the official `MCPServer`. |
| `extensions` | List | No | — | Install extensions from the official SDK. |
| `subscriptions` | Event bus | No | — | Publish changes to listening clients through a shared bus. |
| `cache_hints` | Map by method | No | — | Set freshness and sharing hints for cacheable results. |
| `request_state_key` | `bytes` or `str` | No | Random per server instance | Share a secret across replicas that handle the same input request. |
| `streaming` | Boolean | No | `False` | Set to `True` to allow intermediate notifications over SSE on MCP 2026-07-28. Simple calls may return JSON. For long calls, the Python SDK may switch to SSE to send keepalive pings even without notifications. The default sends only the final result. Subscription streams always use SSE. |
| `logger` | [Logger](logging.md) | No | None | Record calls and turns. |
| `storage` | Function | Actions | None | Map current context to [thread storage](../python/storage.md). |
| `preview` | Boolean | No | `True` | Host policy for approval. |
| `approve` | Function | Actions with preview | None | Receive `offer` and `context` as keywords. Return a boolean directly or asynchronously. Omit for immediate writes. |
| `allowed_hosts` | List of strings | Without OAuth | OAuth resource host and port | Allow trusted Host headers. |
| `context` | Function | For private tools | None | Resolve a request to caller context, optionally asynchronously. |
| `auth` | AuthSettings | With token verifier | None | [OAuth settings](../python/authorization.md#protect-the-mcp-server-with-oauth). |
| `token_verifier` | TokenVerifier | With auth | None | Verify the access token. |

The fields from `name` through `website_url` identify the server. MCP 2026-07-28 clients receive them in `_meta["io.modelcontextprotocol/serverInfo"]`. Clients using the earlier initialization handshake receive `serverInfo` in the `initialize` result.

A client that [skips discovery](https://modelcontextprotocol.io/specification/2026-07-28/basic/lifecycle) when pinning a protocol version needs cached server capabilities and instructions or a `server/discover` request to retrieve them. The server identity in response metadata does not include them.

The factory returns an ASGI app. To reuse a running host, [register tools on its server](../examples/python-mcp.md#add-tools-to-an-existing-server).

## Customize a tool for MCP

Pass `tool_options` alongside `tools`. Use the registered name as the key.

```python
tool_options = {
    "tables": {
        "title": "Available tables",
        "annotations": {"openWorldHint": False},
    }
}
```

- `title`, `icons`, `annotations` and `_meta` describe the tool in `tools/list`. Agent Inside derives `readOnlyHint` from the tool and rejects conflicting values. Annotations never grant access.
- `request_input` receives the official server request context before execution. Return an `InputRequiredResult` to request roots, sampling or elicitation. Return `None` to proceed. Treat replies and echoed state as untrusted. Only the host’s `approve` callback can approve a pending change.
- `content` receives a copy of the validated result. Return MCP content blocks such as text, images, audio, resource links or embedded resources. The original result remains available as `structuredContent`. If rendering throws, the client receives the default JSON text and the result of the operation.

## Protect request state

When a [multi-round request](https://modelcontextprotocol.io/specification/2026-07-28/basic/patterns/mrtr) returns `requestState`, `create_mcp_server()` protects it automatically. The Python SDK encrypts and authenticates the state. Read the verified value with `ctx.params.get("requestState")`. Recheck the caller’s permissions on every round.

State expires after 10 minutes. A changed value, target or argument results in `-32602` before the tool runs. To continue across restarts or replicas, use the same server name and supply the same secret in `request_state_key` (at least 32 random bytes). The two SDKs use different wire formats, so route all rounds to the same language.

For an existing server passed to `register_tools()`, install the official `RequestStateBoundary` middleware on the host.

## Add server capabilities

The SDK calls `configure` once when building the ASGI application. Register resources, URI templates, prompts and completions with the official `MCPServer` decorators. For example, pass `configure=configure` to `create_mcp_server()` to expose a daily menu and a prompt.

```python
from mcp.server import MCPServer


def configure(server: MCPServer) -> None:
    @server.resource("menu://{day}")
    def daily(day: str) -> str:
        return f"Menu for {day}"

    @server.prompt(name="menu")
    def menu() -> str:
        return "What is on the menu today?"
```

Extensions can contribute native tools, resources, middleware and custom methods. A native tool must have a different name from every Agent Inside tool. The host controls access to native tools, resources and prompts. To reuse `enabled` and the approval flow, register the function through `tools` instead.

For change notifications, pass an instance of `InMemorySubscriptionBus` to `subscriptions` and publish events on that instance. Scope the bus to callers who may see the same events. Keep caller-specific results private when setting `cache_hints`.

The HTTP adapter acknowledges only supported notification types requested by the client. Legacy connections do not advertise subscriptions or receive cache hints.

When `request_input` returns an input request, both `create_mcp_server()` and `register_tools()` return `isError: true` to legacy clients without executing the tool. MCP 2026-07-28 clients that lack the required capability receive JSON-RPC error `-32021`.

See the [protocol tests](../../test/protocol.py) for a menu resource, a prompt, argument completion and a subscription.

## register_tools

Pass an existing `Server` as the first argument. The keyword arguments `tools`, `tool_options`, `context`, `storage`, `approve`, `preview` and `logger` have the same roles as above. The function returns the server with the handlers installed. The host manages the transport and authentication.

- [Python reference](python.md#create_mcp_server)
- [Registration tests](../../test/mcp_read.py)
