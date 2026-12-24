# MCP Server · Python

An MCP server makes your [tools](tools.md) available to external clients. The app still controls access and executes each operation. The MCP client runs its own loop, so you need no model or API key.

<a id="serve-a-public-lookup"></a>

## Expose a booking lookup

A guest asks an MCP client about booking B42. Your app supplies the `get_booking` tool, a function that authenticates each request and a storage factory for the authenticated guest. The `agent-inside[mcp]` package creates an ASGI app. `allowed_hosts` lists the hostnames your app serves.

```python
from agent_inside.mcp import create_mcp_server
from booking import get_booking
from auth import authenticated_guest
from database import storage_for

app = create_mcp_server(
    "restaurant", version="1", tools=[get_booking],
    context=authenticated_guest, storage=storage_for,
    allowed_hosts=["booking.example.com"],
)
```

### What the client sees

The client calls `get_booking` with `{"booking_id":"B42"}`. For a booking for two guests at $50 each, the structured result is `{"guests":2,"total":100}`. For a tool returning an array, MCP 2026-07-28 supports the array directly. Legacy clients receive it under `result`.

## Share permissions across callers

### Resolve the guest on every request

`authenticated_guest` verifies the caller and returns trusted context for the request. The booking service must restrict its lookup to bookings the caller may see. The storage factory selects a store for that same scope. A read never calls the factory. An action uses it to save the offer and outcome.

### Check access with `enabled`

MCP requires an explicit `enabled` setting on every tool. When it returns false, the server omits the tool from `tools/list` and refuses a direct `tools/call`. Use `enabled=True` for public data. The host handles [authorization](../guides/authorization.md) on every request.

## Add tools to an existing server

Pass the existing `server` to `register_tools` followed by the keyword options `tools`, `context`, `storage`, `preview`, `approve` and `logger` from the [factory table](#create_mcp_server). It returns the same server. Register before connecting the transport. The host handles authentication, rate limits, origin checks, resources and prompts.

```python
from agent_inside.mcp import register_tools

register_tools(server, tools=[get_booking], context=authenticated_guest, storage=storage_for)
```

Pass a low-level SDK `Server`. The context callback may receive no request on a local transport. Registration installs the list and call handlers and rejects a server that already handles tools. For actions, supply a caller-scoped storage factory and `approve` and use the contract version as the server version.

For `x-mcp-header` parameters, leave `Server.get_tool_input_schema` unset so the SDK looks up the schema among the caller's visible tools.

## Approve a change in the host

### Collect a decision for the displayed offer

Import the [action you defined](approval.md#define-an-action) and the adapters from your own project. Your storage factory scopes each request to the authenticated guest and booking. Your confirmation UI records the tool ID, version, thread ID and displayed action ID before asking the guest. It returns a boolean only after an explicit decision.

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

### Request a new decision when the price changes

If the terms change during approval, MCP asks the user to review the updated terms in the app.
The original decision cannot authorize the new offer. The SDK calls the approval callback only once per request.
Reopen the saved thread as shown below, display the latest offer, and ask for a new decision
using its new action ID. Do not repeat `tools/call`.

### Recover a lost reply

Reuse the server’s action, version and storage scope for the authenticated guest and booking. After a disconnect, do not repeat `tools/call`. Reopen the saved thread with the same configuration and the owner's fresh context.

```python
access = dict(context=context, storage=storage_for(context), version=version)
result = await update_booking.restore(thread_id, **access)
```

If the offer is pending, show it again. On explicit approval, use `await update_booking(action_id=result.action_id, action="approve", **access)`. If the outcome is uncertain, [check the original operation](../guides/recovery.md#restore-the-operation).

### Allow immediate execution

The booking action above requires an approved revision. Use this option only with handlers that support writes without a revision or action ID. For a server where every exposed change can run immediately, set `preview=False` at registration and omit `approve`. Keep the scoped storage factory for write tracking. Clients cannot set this option through tool arguments.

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
