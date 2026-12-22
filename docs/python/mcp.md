# MCP Server · Python

An MCP client can discover and call the [`tables` tool](README.md#read) without going through your chat agent. The client runs its own loop. The server needs no model.

```sh
python -m pip install "agent-inside[mcp]==0.3.0"
```

## create_mcp_server

Pass the tools you want to expose. The public `tables` lookup has [`enabled`](README.md#context-and-permissions) set explicitly.

```python
from agent_inside.mcp import create_mcp_server

app = create_mcp_server("restaurant", version="1", tools=[tables], allowed_hosts=["example.org"])
```

### ASGI

For a local test, set `allowed_hosts=["127.0.0.1:8000"]` and save the tool and app in `restaurant.py`. With Uvicorn installed, run `python -m uvicorn restaurant:app`. Connect your client to `http://127.0.0.1:8000/mcp`.

Use the actual host in production. For private tools, supply a `context` callback that resolves the authenticated caller on each request.

See [MCP authorization](../guides/authorization.md) for caller verification.

### What the client sees

A client listing tools sees `tables` with an integer `guests` argument. With the sample lookup, a call with `{"guests": 6}` returns one time, `20:00`. A client negotiating MCP 2026-07-28 receives `["20:00"]` as structured content. Legacy clients receive `{"result":["20:00"]}`.

## Add tools to an existing server

Register before connecting the transport. The host handles authentication, rate limits, origin checks, resources and prompts.

```python
from agent_inside.mcp import register_tools

register_tools(server, tools=tools, context=resolve_guest)
```

Pass a low-level SDK `Server`. The context callback may receive no request on a local transport. Registration installs the list and call handlers and rejects a server that already handles tools. For actions, supply `storage` and `approve` and use the contract version as the server version.

For `x-mcp-header` parameters, leave `Server.get_tool_input_schema` unset so the SDK looks up the schema among the caller's visible tools.

[Registration tests](../../test/mcp_read.py)

## Approve a change in the host

Use the same [booking tools](drafts.md#from-a-question-to-a-confirmed-change), storage and version for MCP and recovery. Have the confirmation UI record the thread ID before it waits for the authenticated user.

```python
async def approve(*, thread_id, action_id, interrupt, context):
    return await confirm_in_app(context, thread_id, action_id, interrupt)

options = dict(tools=booking_tools, storage=storage, version="booking-v1")
app = create_mcp_server("venue", **options,
    approve=approve, context=authenticated_guest, allowed_hosts=["example.org"])
```

After a disconnect, [recover the original offer](../concepts/approval.md#mcp) using the recorded thread ID.

[Python reference](../api/python.md#create_mcp_server)
