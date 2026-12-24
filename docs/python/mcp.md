# MCP Server · Python

The [Quick Start](README.md#3-expose-the-tool-over-mcp) exposes a price quote. To let an MCP client request a booking change, your app must also identify the guest, keep the offer in scoped storage and collect the guest’s decision. The client supplies the tool arguments. The host controls approval.

## Approve a change in the host

Register the [booking action](approval.md#define-an-action) with your app’s storage factory and confirmation dialog.

```python
from agent_inside.mcp import create_mcp_server
from booking import update_booking
from mcp_ui import confirm_booking_change
from database import storage_for
from auth import authenticated_guest

version = "booking-v1"
app = create_mcp_server(
    "venue",
    tools=[update_booking],
    version=version,
    storage=storage_for,
    approve=confirm_booking_change,
    context=authenticated_guest,
    allowed_hosts=["example.org"],
)
```

Your `authenticated_guest(request)` supplies the guest’s booking service. The SDK calls your UI callback with keyword arguments `offer` and `context`.

### Collect a decision for the displayed offer

Authenticate each request and select storage for that guest and booking. Record the tool ID, version, thread ID and displayed action ID before opening the dialog. Return a boolean from `approve` only after the guest accepts or declines.

### Request a new decision when the price changes

If the total changes from $200 to $220, the SDK leaves the booking unchanged and returns a tool error directing the client to the app. It calls `approve` only once per request. Reopen the saved thread and show the guest the new offer with its new action ID.

### Recover a lost reply

Reuse the server’s action, version and storage scope for the authenticated guest and booking. After a disconnect, do not repeat `tools/call`. Reopen the saved thread with the same configuration and the owner's fresh context.

```python
access = dict(context=context, storage=storage_for(context), version=version)
result = await update_booking.restore(thread_id, **access)
```

If the offer is pending, show it again. On explicit approval, use `await update_booking(action_id=result.action_id, action="approve", **access)`. If the outcome is uncertain, [check the original operation](../guides/recovery.md#restore-the-operation).

### Allow immediate execution

The booking action above requires an approved revision. Use this option only with handlers that support writes without a revision or action ID. For a server where every exposed change can run immediately, set `preview=False` at registration and omit `approve`. Keep the scoped storage factory for write tracking. Clients cannot set this option through tool arguments.

## Add tools to an existing server

Register the same booking action on your low-level SDK `Server` before connecting the transport. Use the contract version as the server version.

```python
from agent_inside.mcp import register_tools

register_tools(
    server, tools=[update_booking], context=authenticated_guest,
    storage=storage_for, approve=confirm_booking_change,
)
```

The context callback may receive no request on a local transport. Registration installs the list and call handlers and rejects a server that already handles tools.

For `x-mcp-header` parameters, leave `Server.get_tool_input_schema` unset so the SDK looks up the schema among the caller's visible tools.

## What MCP clients can access

The SDK checks [`enabled`](tools.md#how-access-differs-by-caller) when listing tools and again before execution. Hidden tools cannot be called by name. The host handles [authorization](../guides/authorization.md) on every request. A read never calls the storage factory.

For lookups that return an array, MCP 2026-07-28 clients receive the array directly. Legacy clients receive it under `result`.

## API reference

### create_mcp_server

| Property | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `name` | string | Yes | — | Server name. |
| `version` | string | Yes | — | Server version. |
| `tools` | Sequence of tools | Yes | — | Set `enabled` on every tool. |
| `logger` | [Logger](../guides/context.md#observing-calls) | No | None | Record calls and turns. |
| `storage` | Function | Actions | None | Map current context to [thread storage](storage.md). |
| `preview` | Boolean | No | `True` | Host policy for approval. |
| `approve` | Function | Actions with preview | None | Receive `offer` and `context` as keywords. Return a boolean directly or asynchronously. Omit for immediate writes. |
| `allowed_hosts` | List of strings | Without OAuth | OAuth resource host and port | Allow trusted Host headers. |
| `context` | Function | For private tools | None | Resolve a request to caller context, optionally asynchronously. |
| `auth` | AuthSettings | With token verifier | None | [OAuth settings](../guides/authorization.md#python). |
| `token_verifier` | TokenVerifier | With auth | None | Verify the access token. |

The factory returns an ASGI app. To reuse a running host, [register tools on its server](#add-tools-to-an-existing-server).

### register_tools

Pass an existing `Server` as the first argument. The keyword arguments `tools`, `context`, `storage`, `approve`, `preview` and `logger` have the same roles as above. The function returns the server with the handlers installed. The host manages the transport and authentication.

[Python reference](../reference/python.md#create_mcp_server) · [Registration tests](../../test/mcp_read.py)
