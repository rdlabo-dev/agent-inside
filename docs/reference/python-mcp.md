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
| `tools` | Sequence of tools | Yes | — | Set `enabled` on every tool. |
| `logger` | [Logger](logging.md) | No | None | Record calls and turns. |
| `storage` | Function | Actions | None | Map current context to [thread storage](../python/storage.md). |
| `preview` | Boolean | No | `True` | Host policy for approval. |
| `approve` | Function | Actions with preview | None | Receive `offer` and `context` as keywords. Return a boolean directly or asynchronously. Omit for immediate writes. |
| `allowed_hosts` | List of strings | Without OAuth | OAuth resource host and port | Allow trusted Host headers. |
| `context` | Function | For private tools | None | Resolve a request to caller context, optionally asynchronously. |
| `auth` | AuthSettings | With token verifier | None | [OAuth settings](../python/authorization.md#protect-the-mcp-server-with-oauth). |
| `token_verifier` | TokenVerifier | With auth | None | Verify the access token. |

The factory returns an ASGI app. To reuse a running host, [register tools on its server](../examples/python-mcp.md#add-tools-to-an-existing-server).

## register_tools

Pass an existing `Server` as the first argument. The keyword arguments `tools`, `context`, `storage`, `approve`, `preview` and `logger` have the same roles as above. The function returns the server with the handlers installed. The host manages the transport and authentication.

- [Python reference](python.md#create_mcp_server)
- [Registration tests](../../test/mcp_read.py)
