# MCP server and client · Python

## Start a local server

Run this public lookup locally without a model or API key.

```sh
python -m pip install "agent-inside[mcp]"
```

```python
from agent_inside import tool
from agent_inside.mcp import create_mcp_server

@tool(enabled=True)
def tables(guests: int) -> list[str]:
    """Find tables tonight"""
    if guests < 1:
        raise ValueError("Expected a positive guest count")
    if guests > 6:
        return []
    return ["19:00", "20:00"] if guests <= 4 else ["20:00"]

app = create_mcp_server(
    "restaurant", version="1", tools=[tables],
    allowed_hosts=["127.0.0.1:8000"],
)
```

```sh
python -m pip install uvicorn
```

```python
import uvicorn

uvicorn.run(app, host="127.0.0.1", port=8000)
```

## Call the tool

Connect a Streamable HTTP client to `http://127.0.0.1:8000/mcp`. List tools and call `tables` with `{"guests": 4}`. Expect `19:00` and `20:00`. Try six guests and only `20:00` remains.

For private data, [check access](../python/tools.md#check-access-with-enabled-and-context) on every request.

## Add tools to an existing server

Register the public lookup on your existing SDK `Server` before connecting the transport.

```python
from agent_inside.mcp import register_tools

register_tools(server, tools=[tables])
```

Registration installs the list and call handlers and rejects a server that already handles tools.

For `x-mcp-header` parameters, leave `Server.get_tool_input_schema` unset so the SDK looks up the schema among the caller's visible tools.

## Authenticate requests

For a private server, [configure OAuth and verify the caller](../guides/authorization.md#python). Check booking ownership in your service.

## Approve a change in the host

[Register the booking action and collect a decision](../python/approval.md#request-approval-over-mcp). Save the server version and thread ID before displaying the offer.

### Recover a lost reply

Reuse the server’s action, version and storage scope for the authenticated guest and booking. After a disconnect, do not repeat `tools/call`. Reopen the saved thread with the same configuration and the owner's fresh context.

```python
access = dict(context=context, storage=storage_for(context), version=version)
result = await update_booking.restore(thread_id, **access)
```

If the offer is pending, show it again. On explicit approval, use `await update_booking(action_id=result.action_id, action="approve", **access)`. If the outcome is uncertain, [check the original operation](../guides/recovery.md#restore-the-operation).

[MCP server options and access rules](../reference/python-mcp.md)
