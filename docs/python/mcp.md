# MCP Server · Python

Run a local server with a public lookup. The MCP client runs its own loop, so you need no model or API key.

```sh
python -m pip install "agent-inside[mcp]" uvicorn
```

## create_mcp_server

Save this as `restaurant.py` (Python 3.12+). MCP requires an explicit `enabled` setting.

```python
from agent_inside import tool
from agent_inside.mcp import create_mcp_server

@tool(enabled=True)
def tables(guests: int) -> list[str]:
    """Find tables tonight"""
    if guests < 1:
        raise ValueError("Expected a positive guest count")
    return ["19:00", "20:00"] if guests <= 4 else ["20:00"]

app = create_mcp_server("restaurant", version="1", tools=[tables],
                        allowed_hosts=["127.0.0.1:8000"])
```

```sh
python -m uvicorn restaurant:app --host 127.0.0.1 --port 8000
```

### What the client sees

In another terminal, call `tables` for six guests. Expect only `20:00`.

```sh
curl -sS http://127.0.0.1:8000/mcp \
  -H 'Content-Type: application/json' -H 'Accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"tables","arguments":{"guests":6}}}'
```

In a Streamable HTTP client, connect to `http://127.0.0.1:8000/mcp` and list tools. MCP 2026-07-28 returns `["20:00"]` as structured content for this call. Legacy clients and the request above receive `{"result":["20:00"]}`.

### ASGI

Use the actual host in production. Supply a `context` callback for private tools.

## Share permissions across callers

Reuse `tool` and `create_mcp_server` from above. The chat call uses your configured model and may incur charges. The sample guest can read the 19:00 booking. In your app, derive the guest from the [authenticated request](../guides/authorization.md) and check access again in the service.

```python
from types import SimpleNamespace
from agent_inside import Agent

@tool(enabled=lambda guest: guest.can_view)
def booking(*, context) -> str:
    """Read my booking time"""
    return context.time

tools = [booking]
guest = SimpleNamespace(can_view=True, time="19:00")
time = booking(context=guest)

async def ask(model, guest):
    return await Agent(model, tools=tools).run("When is my booking?", context=guest)

private_app = create_mcp_server("venue", version="1", tools=tools,
    allowed_hosts=["example.org"], context=lambda request: request.state.guest)
```

Call `await ask(model, guest)` while the model client is open. For MCP, authentication middleware must set `request.state.guest` on every request.

With permission denied, the direct call fails and the tool is hidden from chat and MCP.

## Add tools to an existing server

Register before connecting the transport. The host handles authentication, rate limits, origin checks, resources and prompts.

```python
from agent_inside.mcp import register_tools

register_tools(server, tools=[tables])
```

Pass a low-level SDK `Server`. For private tools, supply `context=resolve_guest`. The context callback may receive no request on a local transport. Registration installs the list and call handlers and rejects a server that already handles tools. For actions, supply a caller-scoped storage factory and `approve` and use the contract version as the server version.

For `x-mcp-header` parameters, leave `Server.get_tool_input_schema` unset so the SDK looks up the schema among the caller's visible tools.

## Approve a change in the host

Use the same [booking tools](approval.md#define-an-action), scoped storage and version for MCP and recovery. Have the confirmation UI record the tool ID, version, thread ID and displayed action ID before it waits for the authenticated user. `storage_for(context)` is the app adapter scoped to the authenticated owner and resource.

```python
async def approve(*, offer, context):
    return await confirm_in_app(context, offer.thread_id, offer.action_id, offer)

options = dict(tools=booking_tools, version="booking-v1")
app = create_mcp_server(
    "venue",
    **options,
    storage=storage_for,
    approve=approve,
    context=authenticated_guest,
    allowed_hosts=["example.org"],
)
```

For a server where every exposed change can run immediately, set `preview=False` at registration and omit `approve`. Keep the scoped storage factory for write tracking. Clients cannot set this option through tool arguments.

If the terms change during approval, MCP asks the user to review the updated terms in the app.
The original decision cannot authorize the new offer. The SDK calls the approval callback only once per request.
Reopen the saved thread as shown below, display the latest offer, and [ask for a new decision](approval.md)
using its new action ID. Do not repeat `tools/call`.

### Recover a lost reply

Scope the MCP server’s storage to the authenticated owner and resource. Use the same scope for recovery. After a disconnect, do not repeat `tools/call`. Reopen the saved thread with the same configuration and the owner's fresh context.

```python
access = dict(context=context, storage=storage_for(context), version=options["version"])
result = await update.restore(thread_id, **access)
```

If the offer is pending, show it again. On explicit approval, use `await update(action_id=result.action_id, action="approve", **access)`. If the outcome is uncertain, [check the original operation](../guides/recovery.md#restore-the-operation).

[Python reference](../reference/python.md#create_mcp_server) · [Registration tests](../../test/mcp_read.py)
