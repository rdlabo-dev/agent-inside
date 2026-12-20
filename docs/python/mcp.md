# Share tools between chat and MCP

Let an external assistant check availability using the same Python function
as in-app chat. The assistant supplies the model. The server uses the
[official Python SDK](https://github.com/modelcontextprotocol/python-sdk)
for stateless Streamable HTTP. For updates, [offer a versioned action](#offer-a-change). The app controls [approval and commit](confirmation.md).

Use CPython 3.12+ on Linux (x86_64, arm64), macOS arm64 or Windows x86_64.
Include `chat` if you also use the built-in Chat Completions provider.

```sh
# From the repository root with Rust installed
python -m pip install './sdk/python[mcp]'
```

## Share a lookup

Set `enabled` explicitly on every tool you expose over MCP. Use `True` for
reads available to every authenticated caller. Chat alone accepts plain functions.

```python
from agent_inside import ToolKind, tool
from agent_inside.mcp import create_mcp_server

@tool(kind=ToolKind.READ, enabled=True)
def stock():
    """Look up available stock."""
    return {"available": 12}

app = create_mcp_server("shop", tools=[stock], allowed_hosts=["shop.example.com"])
```

## Share a permission rule

Bind the venue to the authenticated caller. Use the current membership
and the credential's scopes from your authentication layer. Neither value
comes from model arguments or MCP request metadata.

```python
from agent_inside import ToolKind, tool
from agent_inside.mcp import create_mcp_server

@tool(kind=ToolKind.READ, enabled=lambda user: user.can_view_tables)
def tables(guests: int, *, context) -> list[str]:
    """Find tables tonight"""
    if guests < 1:
        raise ValueError("Expected at least one guest")
    return context.venue.find_tables(guests)

tools = [tables]
app = create_mcp_server(
    "restaurant", allowed_hosts=["booking.example.com"],
    tools=tools, context=lambda request: request.state.user,
)
```

Derive `can_view_tables` from current membership and granted access.
For in-app chat, use `Agent(model, tools=tools)` and pass the same trusted
user as `context` to `agent.run`. Listing and
dispatch each evaluate `enabled` with the current request's user.

Run the returned ASGI app with lifespan enabled. Protect `/mcp` with your
authentication middleware. Verify credentials and load the current user,
tenant, permissions and scopes into `request.state.user` on every request.
Reject unauthenticated requests before dispatch. For a mounted app, run
`app.router.lifespan_context(app)` in the parent lifespan.

## Check what the caller can see

Chat can derive a [preview](tools.md#preview-a-change) from an action.
To offer quotes over MCP, include a separate read in `tools_for` for
authorized callers. Reuse the pricing function and return only the public
quote fields. Check that a caller with quote access alone can list and
call the read and cannot invoke the action.

- `tools(request)` may be synchronous or async. Return only authorized,
  functions. An empty list hides all tools. Listing
  and calling both resolve the catalog again, including calls by name.
- Check the target venue in the service. Mark writes explicitly with `ToolKind.ACTION`.
- The client sees docstrings, parameter schemas, declared output schemas and the
  [public result](tools.md#select-public-fields). Select public fields in the lookup. The adapter rejects invalid
  inputs before dispatch and keeps handler exception details private.
- Responses include JSON text and structured content. Older protocol versions
  keep records at the top level and wrap non-object values under `result`.
  For `PublicStock | None`, a missing record becomes `{"result": null}`.
  Check [which fields are public](tools.md#validate-a-read-result) before enabling MCP. The default `max_result_bytes` is 1 MiB (minimum 256 bytes).
- Set `allowed_hosts` to your HTTP hostnames including nonstandard ports.
  List trusted browser origins in `allowed_origins` when needed. The default
  limit is 100 tool calls per second per server instance. Configure
  `max_calls_per_second` locally and enforce distributed quotas at your gateway.
- Set `page_size` to paginate visible tools. Your resource, template and
  prompt callbacks keep control of their own cursors.

To [limit booking changes across chat and MCP](../architecture.md#account-for-usage-across-requests),
check the allowance in the booking service. MCP clients run their own models.

## Offer a change

Reuse the [action and preview](tools.md#preview-a-change) from chat. The MCP server needs no model.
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

app = booking_server([update])
```

Without a host approval journal, only enabled reads and drafts are available.
To expose writes, supply both `version` and `operation`. Bump the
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

Pass `title`, `description`, `website_url`, `icons` and `instructions` to
`create_mcp_server` for server information. Set a display name with
`@tool(kind=ToolKind.READ, enabled=True, title="Available stock")`. For the [stock lookup](#share-a-lookup),
pass `tool_metadata={stock: {"openWorldHint": False}}`. Metadata follows the
function object. A request resolver must return that same function to reuse
its metadata. The adapter derives `readOnlyHint`
from the tool kind. Supply `destructiveHint`, `idempotentHint` and
`openWorldHint` only when known. The client can also display `icons`
and read public `_meta` values.

Other server options pass directly to the installed MCP SDK's `Server`.
Agent Inside owns `on_list_tools`, `on_call_tool` and `get_tool_input_schema`.
Reuse the SDK's async callbacks for `on_list_resources`,
`on_list_resource_templates`, `on_read_resource`, `on_list_prompts`,
`on_get_prompt` and `on_completion`. Each receives the SDK request context
and parameters. Check the authenticated principal in each callback,
including direct reads and prompt requests. Tool grants do not authorize
resource or prompt access.
