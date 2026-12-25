# MCP server and client (Python)

## Start a local server

Try a public availability lookup locally without a model or API key.

```sh
python -m pip install "agent-inside[mcp]"
```

```python
from agent_inside import tool
from agent_inside.mcp import create_mcp_server

@tool(enabled=True)
def tables(guests: int) -> list[str]:
    """Check table availability tonight"""
    if guests < 1:
        raise ValueError("Specify at least one guest")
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

Connect to `http://127.0.0.1:8000/mcp` with a Streamable HTTP client. List the tools and call `tables` with `{"guests": 4}`. You should see `19:00` and `20:00`. Change the count to six and only `20:00` remains.

For private data, [check access](../python/tools.md#2-pass-app-data-through-context) on every request.

## Add tools to an existing server

Register the public lookup with an existing MCP SDK `Server` instance before connecting the transport.

```python
from agent_inside.mcp import register_tools

register_tools(server, tools=[tables])
```

Registration installs handlers for listing and calling tools. You cannot register tools on a server that already handles them.

For `x-mcp-header` parameters, leave `Server.get_tool_input_schema` unset. The SDK looks up the schema among the tools visible to the caller.

## Authenticate requests

On a private server, [configure OAuth to verify the caller](../python/authorization.md#protect-the-mcp-server-with-oauth) and have the booking service check ownership.

## Approve changes in the host

[Register the booking action and collect the user's decision](../python/approval.md#request-approval-over-mcp). Save the server version and thread ID before displaying the proposal.

### Recover a missed response

Use the same action and version as the server. Scope storage to the authenticated user and booking. After a disconnect, reopen the saved thread with the same settings and the owner's current context. Do not resend `tools/call`.

```python
access = dict(context=context, storage=storage_for(context), version=version)
result = await update_booking.restore(thread_id, **access)
```

If approval is pending, show the proposal again. Once the user explicitly approves, call `await update_booking(action_id=result.action_id, action="approve", **access)`. If the outcome is unknown, [check the original operation](../python/approval.md#recover-when-no-response-arrives-after-approval).

[MCP server options and access rules](../reference/python-mcp.md)
