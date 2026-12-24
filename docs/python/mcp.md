# MCP Server · Python

An MCP server makes your [tools](tools.md) available to external clients. The app still controls access and executes each operation. The MCP client runs its own loop, so you need no model or API key.

```sh
python -m pip install "agent-inside[mcp]" uvicorn
```

## Serve a public lookup

Start with the [table lookup](agent.md#ask-about-available-tables). Register only the tools this client may use. A guest count of four returns two times. Six guests can only book at 20:00.

Save this as `restaurant.py`. MCP requires an explicit `enabled` setting.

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

### Resolve the guest on every request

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

### Verify denied access

Set `can_view` to `False` for the test guest. The direct call fails and the tool is hidden from chat and MCP. Check the client’s tool list again with access restored.

## Add tools to an existing server

Pass the existing `server` to `register_tools` followed by the keyword options `tools`, `context`, `storage`, `preview`, `approve` and `logger` from the [factory table](#create_mcp_server). It returns the same server. Register before connecting the transport. The host handles authentication, rate limits, origin checks, resources and prompts.

```python
from agent_inside.mcp import register_tools

register_tools(server, tools=[tables])
```

Pass a low-level SDK `Server`. For private tools, supply `context=resolve_guest`. The context callback may receive no request on a local transport. Registration installs the list and call handlers and rejects a server that already handles tools. For actions, supply a caller-scoped storage factory and `approve` and use the contract version as the server version.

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
Reopen the saved thread as shown below, display the latest offer, and [ask for a new decision](approval.md)
using its new action ID. Do not repeat `tools/call`.

### Recover a lost reply

Use the action and storage factory [imported above](#approve-a-change-in-the-host). Scope the MCP server’s storage to the authenticated owner and resource. Use the same scope for recovery. After a disconnect, do not repeat `tools/call`. Reopen the saved thread with the same configuration and the owner's fresh context.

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
