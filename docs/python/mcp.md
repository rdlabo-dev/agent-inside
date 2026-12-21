# Share tools between chat and MCP

[Compare chat and MCP offline](../README.md#compare-chat-and-mcp-offline)
before connecting a server. Both should return `7 pm or 8 pm` for four guests.
The external assistant supplies its own model. Your app serves the same
`tables` lookup over Streamable HTTP. The adapter uses the [Python MCP SDK](https://github.com/modelcontextprotocol/python-sdk).

Install the MCP extra in the [same environment as the quickstart](README.md#ask-about-a-table).
Use CPython 3.12+ on Linux (x86_64, arm64), macOS arm64 or Windows x86_64.

```sh
# From the repository root with Rust installed
python -m pip install './sdk/python[mcp]'
```

## Share a lookup

In `first.py`, import `tool` from `agent_inside` and add `@tool(enabled=True)` above `def tables` for this public venue. Chat alone needs no MCP grant.

Import the same `tools` from [first.py](README.md#ask-about-a-table).
The module guard keeps the chat client closed when you import it.
Use the host your authenticated ASGI app serves.

```python
from first import tools
from agent_inside.mcp import create_mcp_server

app = create_mcp_server(
    "restaurant", tools=tools, allowed_hosts=["booking.example.com"],
)
```

Run the ASGI app with lifespan enabled and protect `/mcp` with authentication
middleware. For a mounted app, run `app.router.lifespan_context(app)` in the
parent lifespan.

Check that `tools/list` includes `tables`. Call it with `{"guests":4}` and
expect 7 pm and 8 pm. With six guests, expect only 8 pm. Check the output
schema in `tools/list`. Older clients receive the array under
`structured_content["result"]` instead of directly in `structured_content`.

## Share a permission rule

For a private venue, use the [scoped lookup](tools.md#offer-a-tool-only-when-it-is-available)
in `first.py` and supply the current user on each request.

```python
app = create_mcp_server(
    "restaurant", allowed_hosts=["booking.example.com"],
    tools=tools, context=lambda request: request.state.user,
)
```

Derive `can_view_tables` from current membership and granted access.
For in-app chat, use `Agent(model, tools=tools)` and pass the same trusted
user as `context` to `agent.run`. Listing and
dispatch each evaluate `enabled` with the current request's user.

Verify credentials and load the current user, tenant, permissions and scopes
into `request.state.user` on every request. Reject unauthenticated requests
before dispatch.

## Check what the caller can see

List and call `tables` with the private venue user. Revoke access and
repeat both requests. The tool must disappear from discovery and the call
must fail before reaching the venue.

Chat can derive a [preview](tools.md#preview-a-change) from an action.
To offer quotes over MCP, register a separate read for
authorized callers. Reuse the pricing function and return only the public
quote fields. Check that a caller with quote access alone can list and
call the read and cannot invoke the action.

For a dynamic catalog, `tools(request)` can return authorized functions
synchronously or asynchronously. Listing and calling both resolve it again.
Check ownership in the service. Clients see docstrings, schemas and
[public results](tools.md#select-public-fields) as JSON text and structured content.

| Setting | Check before deployment |
| --- | --- |
| `allowed_hosts`, `allowed_origins` | Include nonstandard ports and only trusted browser origins. |
| `max_result_bytes` | Default 1 MiB, minimum 256 bytes. |
| `max_calls_per_second` | Rolling limit across callers, 100 per server instance by default. Pass a positive integer. Apply distributed quotas at the gateway. |
| `page_size` | Paginates tools. Other callbacks own their cursors. |

To [limit booking changes across chat and MCP](../architecture.md#account-for-usage-across-requests),
check the allowance in the booking service. MCP clients run their own models.

## Offer a change

Reuse the [action and preview](tools.md#preview-a-change) from chat. The MCP server needs no model.
For one-time approvals, bind the approval store to the authenticated user and booking.

```python
async def consume(request, offer):
    return await request.state.approvals.consume_once(offer["key"], offer["preview"])

app = create_mcp_server(
    "booking", tools=booking_tools, version="booking-v1", allowed_hosts=["booking.example.com"],
    context=lambda request: request.state.booking, consume_approval=consume,
)
```

The SDK matches the server version, tool name,
normalized input and complete preview. Save the preview and return `None` while
waiting. Consume an unexpired, explicit approval atomically and return its
private business idempotency key. The match key is never proof of consent.
A changed preview needs a new decision. The handler can also inspect
`offer["name"]` and `offer["input"]`. If you need to recover a write after a lost
response, use a [separate operation journal](#separate-operation-journal).

### Separate operation journal

This server expects middleware to authenticate the request and provide
a trusted operation ID, a journal and request-scoped services.

```python
from agent_inside.mcp import create_mcp_server

def booking_server(tools):
    def operation(request, name, args):
        ctx = request.state.booking
        return ctx.operation_id, ctx.journal

    return create_mcp_server(
        "booking", tools=tools, version="booking-v1", allowed_hosts=["booking.example.com"],
        context=lambda request: request.state.booking, operation=operation,
    )

app = booking_server(booking_tools)
```

Without either approval handler, only enabled reads and drafts are available.
For journaled writes, supply both `version` and `operation`. Bump the
version when the action contract changes. A direct call bypasses model inference. The resolver
must bind a stable business ID and durable journal to the authenticated
tenant, user and intended operation. Reuse them across retries, but never
derive identity from model arguments. Keep outstanding operations on the
original transport. A different call with the same ID conflicts.

Implement `journal.approve(record, *, context)` to verify the guest’s
decision for the exact saved record. Return `False` while waiting. On approval,
return the record under `approved` with current `authorized`, `valid` and
`revision` facts. Check permission, expiry and revision again at claim time.

On `confirmation_required`, review the private pending record in the app.
Clients supporting form elicitation can request a recheck. Their response
cannot grant approval. Other clients can call again with the same arguments.
The app must verify and atomically claim the [exact approval](confirmation.md#resume-the-operation).
By default, only the status crosses MCP. An action with `to_model_output`
shares the explicitly projected receipt as `text`. Keep private data out of
that projection. A large receipt returns `completed` with `outputOmitted: true`.
A draft returns `proposed` without executing a write. On a lost response, the server attempts receipt
reconciliation and a later call can resume it. For `outcome_unknown`, keep
the original ID and check the business record. Never start a second write.
For `thread_conflict`, stop and check the operation binding. A confirmed
`not_executed` or `version_conflict` requires a fresh operation.

## Resources and prompts

Use `tool_metadata={tables: {"openWorldHint": False}}` for the original
function, including in dynamic catalogs. The adapter derives `readOnlyHint`
from tool kind. Supply other hints only when known.

Agent Inside owns `on_list_tools`, `on_call_tool` and `get_tool_input_schema`.
Pass the MCP SDK’s resource, prompt and completion callbacks to
`create_mcp_server`. Each receives request context and parameters.
Check authorization separately in each callback, including direct reads.
