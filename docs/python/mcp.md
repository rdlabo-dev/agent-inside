# MCP Server · Python

Expose a read tool to an MCP client. The client runs its own loop, so the server needs no model.

```sh
python -m pip install "agent-inside[mcp]==0.3.0"
```

## create_mcp_server

Reuse your public `tables` tool or copy the imports and `tables` definition from [lookup.py](README.md#read) into `restaurant.py`. Skip the demo call and add the following code in the same file. MCP registration requires an explicit `enabled` value.

```python
from agent_inside.mcp import create_mcp_server

app = create_mcp_server("restaurant", version="1", tools=[tables], allowed_hosts=["example.org"])
```

### ASGI

For a local test, set `allowed_hosts=["127.0.0.1:8000"]` before starting the server. With Uvicorn installed, run `python -m uvicorn restaurant:app`. Connect your client to `http://127.0.0.1:8000/mcp`.

Use the actual host in production. For private tools, supply a `context` callback that resolves the authenticated caller on each request.

See [MCP authorization](../guides/authorization.md) for caller verification.

### What the client sees

A client listing tools sees `tables` with an integer `guests` argument. With the sample lookup, a call with `{"guests": 6}` returns one time, `20:00`. A client negotiating MCP 2026-07-28 receives `["20:00"]` as structured content. Legacy clients receive `{"result":["20:00"]}`.

## Add tools to an existing server

Register before connecting the transport. The host handles authentication, rate limits, origin checks, resources and prompts.

```python
from agent_inside.mcp import register_tools

register_tools(server, tools=[tables])
```

Pass a low-level SDK `Server`. For private tools, supply `context=resolve_guest`. The context callback may receive no request on a local transport. Registration installs the list and call handlers and rejects a server that already handles tools. For actions, supply `storage` and `approve` and use the contract version as the server version.

For `x-mcp-header` parameters, leave `Server.get_tool_input_schema` unset so the SDK looks up the schema among the caller's visible tools.

## Approve a change in the host

Use the same [booking tools](approval.md#define-an-action), storage and version for MCP and recovery. Have the confirmation UI record the thread ID before it waits for the authenticated user.

```python
async def approve(*, thread_id, action_id, interrupt, context):
    return await confirm_in_app(context, thread_id, action_id, interrupt)

options = dict(tools=booking_tools, storage=storage, version="booking-v1")
app = create_mcp_server("venue", **options,
    approve=approve, context=authenticated_guest, allowed_hosts=["example.org"])
```

### Recover a lost reply

After a disconnect, do not repeat `tools/call`. Reopen the saved thread with the same configuration and the owner's fresh context.

```python
from agent_inside import Agent

actions = Agent(**options)
result = await actions.thread(id=thread_id).restore(context=context)
```

If the offer is pending, show it again. If the outcome is uncertain, [check the original operation](../guides/recovery.md#restore-the-operation).

[Python reference](../reference/python.md#create_mcp_server) · [Registration tests](../../test/mcp_read.py)
