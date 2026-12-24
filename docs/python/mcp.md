# MCP Server · Python

## Connect an MCP client

Use the [local server from Quick Start](README.md#3-expose-the-tool-over-mcp) with steps 1 and 3 only.

Run the ASGI app from the directory containing `restaurant.py`.

```sh
python -m pip install uvicorn
python -m uvicorn restaurant:app --host 127.0.0.1 --port 8000
```

Connect a Streamable HTTP client to `http://127.0.0.1:8000/mcp`. List tools and call `tables` with `{"guests": 4}`. Expect `19:00` and `20:00`. Try six guests and only `20:00` remains.

The lookup is public. For private tools, [authenticate the caller](../guides/authorization.md) and [check access](tools.md#check-access-with-enabled-and-context) on every request.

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

[MCP server options and access rules](../reference/python-mcp.md)
