# MCP Server · Python

Expose [enabled tools](README.md#context-and-permissions) to an MCP client. The client runs its own loop. The server needs no model.

`python -m pip install "agent-inside[mcp]==0.3.0"`

## create_mcp_server

For a public `tables` tool from your app, replace `example.org` with your host and mount `app` as an ASGI app.

```python
from agent_inside.mcp import create_mcp_server

app = create_mcp_server("restaurant", version="1", tools=[tables], allowed_hosts=["example.org"])
```

[Authenticate requests](../guides/authorization.md#python) and supply fresh context through the `context` callback for private tools.

## Add tools to an existing server

Register before connecting a transport. The host owns authentication, rate limiting, origin checks and any resources or prompts.

Import `register_tools` from `agent_inside.mcp`. Call `register_tools(server, tools=tools, context=resolve_guest)` on a low-level SDK Server. The callback receives the request, which may be absent on a local transport. The adapter takes ownership of both tool handlers and rejects a server already handling tools. For actions supply `storage` and `approve` and set the server version to the contract version.

See [the registration tests](../../test/mcp_read.py).

For tools with `x-mcp-header` parameters, leave `Server.get_tool_input_schema` unset. The MCP SDK checks the request against the caller's visible tools. A custom lookup would override that check.

## Approve a change in the host

Record the thread ID before asking the user. Share the [booking tools](drafts.md#from-a-question-to-a-confirmed-change), storage and version with the agent that recovers changes.

```python
async def approve(*, thread_id, action_id, interrupt, context):
    return await confirm_in_app(context, thread_id, action_id, interrupt)

options = dict(tools=booking_tools, storage=storage, version="booking-v1")
app = create_mcp_server("venue", **options,
    approve=approve, context=authenticated_guest, allowed_hosts=["example.org"])
```

After a disconnect, avoid a second tool call. To recover, call `await Agent(**options).thread(id=thread_id).restore(context=context)` with the same authorized owner.

[Host approval and recovery](../concepts/approval.md#mcp) · [Python reference](../api/python.md#create_mcp_server)
