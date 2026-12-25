# MCP API reference (Python)

## What MCP clients can access

The SDK checks [`enabled`](python-tools.md#check-access-with-enabled-and-context) when listing tools and again before execution. Hidden tools cannot be called by name. The host handles [authorization](../python/authorization.md) on every request. A read never calls the storage factory.

When a lookup returns an array, MCP 2026-07-28 clients receive it directly.

### Allow immediate execution

The [tool that updates a booking](../python/approval.md#ask-for-approval-before-running-a-tool) requires an approved revision. Only disable approval for handlers that support writes without a revision or proposal ID. For a server where every exposed change can run immediately, set `preview=False` at registration and omit `approve`. Keep the scoped storage factory for write tracking. Clients cannot set this option through tool arguments.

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
| `configure` | Function | No | — | Register resources, prompts and completions on the official `Server`. |
| `extensions` | List | No | — | Install extensions from the official SDK. |
| `subscriptions` | Event bus | No | — | Publish changes to listening clients through a shared bus. |
| `cache_hints` | Map by method | No | — | Set freshness and sharing hints for cacheable results. |
| `streaming` | Boolean | No | `False` | Set to `True` to allow intermediate notifications over SSE. Short calls may still return JSON. The default sends only the final result. |
| `logger` | [Logger](logging.md) | No | None | Record calls and turns. |
| `storage` | Function | Actions | None | Map current context to [thread storage](../python/storage.md). |
| `preview` | Boolean | No | `True` | Host policy for approval. |
| `approve` | Function | Actions with preview | None | Receive `offer` and `context` as keywords. Return a boolean directly or asynchronously. Omit for immediate writes. |
| `allowed_hosts` | List of strings | Without OAuth | OAuth resource host and port | Allow trusted Host headers. |
| `context` | Function | For private tools | None | Resolve a request to caller context, optionally asynchronously. |
| `auth` | AuthSettings | With token verifier | None | [OAuth settings](../python/authorization.md#protect-the-mcp-server-with-oauth). |
| `token_verifier` | TokenVerifier | With auth | None | Verify the access token. |

The fields from `name` through `website_url` identify the server. MCP 2026-07-28 clients receive them in `_meta["io.modelcontextprotocol/serverInfo"]`. Clients using the earlier initialization handshake receive `serverInfo` in the `initialize` result.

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

## Add server capabilities

The SDK calls `configure` once when building the ASGI application. Register only capabilities the caller may access. The `enabled` checks on Agent Inside tools do not apply to resources or prompts you register yourself.

For change notifications, pass an instance of `InMemorySubscriptionBus` to `subscriptions` and publish events on that instance. Scope the bus to callers who may see the same events. Keep caller-specific results private when setting `cache_hints`.

See the [protocol tests](../../test/protocol.py) for a menu resource, a prompt, argument completion and a subscription.

## register_tools

Pass an existing `Server` as the first argument. The keyword arguments `tools`, `tool_options`, `context`, `storage`, `approve`, `preview` and `logger` have the same roles as above. The function returns the server with the handlers installed. The host manages the transport and authentication.

- [Python reference](python.md#create_mcp_server)
- [Registration tests](../../test/mcp_read.py)
