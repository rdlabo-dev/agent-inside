# Register typed functions

Plain functions are reads. A preview identifies an action. Import `ToolKind` from `agent_inside`. Use `kind=ToolKind.ACTION` for other writes and `kind=ToolKind.PROPOSAL` for drafts.

## Look up tables

For chat alone, pass a typed read function directly in `tools=[tables]`.
Add `@tool(enabled=True)` only for a public lookup shared with MCP, or
supply a predicate for restricted access.

Start with the [public lookup](README.md#ask-about-a-table). Replace the sample
times with a call to your public venue’s availability service.

```python
from agent_inside import tool

@tool(enabled=True)
def tables(guests: int) -> list[str]:
    """Find tables tonight"""
    if guests < 1:
        raise ValueError("Expected at least one guest")
    return venue.find_tables(guests)
```

Keep `tools = [tables]` for chat and [MCP](mcp.md). Chat accepts plain
functions as reads. MCP requires explicit `enabled`. Mark writes as actions
and [form edits as proposals](#draft-a-change).

## Offer a tool only when it is available

Replace the public lookup and `tools` list with this block. In `first.py`,
pass `context=user` to `agent.run`.
Load the user and venue from the authenticated request.

```python
@tool(enabled=lambda user: user.can_view_tables)
def tables(guests: int, *, context) -> list[str]:
    """Find tables tonight"""
    if guests < 1:
        raise ValueError("Expected at least one guest")
    return context.venue.find_tables(guests)

tools = [tables]
```

Use the same user for [MCP](mcp.md#share-a-permission-rule). With access revoked,
the lookup must disappear from discovery and a call by name must fail.
Keep record checks in the service. Calling a Python function directly bypasses
the SDK’s checks. Start a new thread when access changes.

## Dates in portable tools

Use the same concrete ISO date for chat and MCP. For “tomorrow”, pass the
selected venue’s business date from trusted app state on each turn.

```python
result = await thread.run(
    "How many bookings tomorrow?",
    instructions="Business date: 2026-12-19 (Saturday). Weeks start Monday.",
)
```

The expected lookup is `2026-12-20`. A `str` annotation alone does not
validate dates. Check the ISO value and business rules in the app.
For a change, show the concrete date in the preview.

## Preview a change

“What would four cost?” should return ¥19,500, up ¥8,000 from ¥11,500 for
two. Your booking service reads the selected reservation and quotes the price
without saving. Pass that service as `ctx.booking`. The revision must cover
the booking and the quoted terms.

```python
from agent_inside import Agent, tool

def quote(guests: int, *, context):
    if guests < 1:
        raise ValueError("Expected at least one guest")
    price = context.booking.quote(guests)
    return {
        "revision": price.revision,
        "summary": f"Change the booking for {price.date}?",
        "changes": {
            "guests": {"before": price.current.guests, "after": guests},
            "totalJPY": {"before": price.current.total_jpy, "after": price.total_jpy},
        },
    }

@tool(enabled=lambda ctx: ctx.can_edit, preview_in_chat=quote)
def update(guests: int, *, context, expected_version, idempotency_key):
    """Change the party size of the selected booking"""
    return context.booking.commit(guests, expected_version, idempotency_key)

booking_tools = [update]
```

An action can request the private keyword-only `idempotency_key`. Chat supplies
the run ID, including on resume. MCP uses the host's operation ID or the key returned by `consume_approval`.
Scope the key to the authenticated owner and operation in your service and
enforce uniqueness in the write transaction.

Inside `async with connect() as model:`, set `agent = Agent(model, tools=booking_tools)`. Ask
`await agent.run("What would four cost?", context=ctx)`. Verify that the
booking still has two guests and that no approval is pending. Use
[confirmation](confirmation.md) for “Change my booking to three.”

The generated `preview_update` read shares the action’s access check and
exposes only the summary, changes and optional warnings. Keep the revision
private. Use a side-effect-free preview with no pagination or `to_model_output`.
For other audiences or MCP, register a separate read with its own access rule.
The chat name is limited to 64 characters and collisions are rejected.

On approval, `commit` must recheck authorization, guest count and revision
and save once per operation ID in the same transaction. Return a receipt
string or `{"status": "version_conflict"}` if the terms changed.

## Define inputs

Use named parameters. The SDK accepts `str`, `bool`, safe integers, single-type
`Literal` values, lists and nonrecursive `TypedDict` objects. A nullable
parameter such as `sku: str | None` is still required. Give it a default of
`None` to allow omission. Validate business rules inside the handler.

## Validate a read result

Read results support the input types plus finite `float` measurements and
`dict[str, T]` collections of public values. For example,
`-> list[str]` checks each time returned by `tables`. Use a `TypedDict` to
declare public fields. Select those fields in the function. Unexpected
fields cause validation to fail before a result reaches the model or MCP.
Chat raises `ValueError` and MCP returns a tool error.

Before sharing an existing function, check the whole return annotation.
MCP clients can see every declared field name, including optional fields,
and every `Literal` choice even when no matching records are returned.
Use a dedicated public type when an internal record contains private fields.

```python
from typing import TypedDict

class PublicStock(TypedDict):
    available: int
    price: float

def stock(sku: str) -> PublicStock:
    """Check availability and price."""
    row = inventory.get(sku)
    return {"available": row.available, "price": row.price}
```

For a fixed record, declare only the public fields. For a collection such as per-store
counts, use `dict[str, int]` only if every key and count can be disclosed.
An unsupported annotation can prevent the whole MCP catalog from loading.

A function with no parameters accepts only empty arguments. Omitting the
return annotation keeps the existing JSON result behavior. An unsupported
annotation raises `TypeError` when the read is registered. Action receipts
keep their own [approval contract](confirmation.md).

With multiple reads and at least one annotated result, the built-in
Chat Completions reviewer can see signatures such as `tables(guests) -> string[]`.
Only reads offered in that step contribute. Both SDKs omit the entire
summary above 4,096 UTF-16 code units.

## Read from a database

Pass an authorized SQLite connection and a [model](providers/README.md) to
`ask_stock`.

```python
from agent_inside import Agent

async def ask_stock(db, model, question):
    def stock(sku: str) -> int:
        """Count bottles on hand for one SKU."""
        row = db.execute(
            "SELECT coalesce(sum(quantity), 0) FROM inventory WHERE sku = ?",
            (sku,),
        ).fetchone()
        return row[0]

    result = await Agent(model, tools=[stock]).run(question)
    if result.finish_reason != "completed":
        raise RuntimeError(result.finish_reason)
    return result.text
```

Use async handlers for network I/O. Synchronous handlers run inline.
Return JSON-compatible values and copy mutable buffers before returning.

Compare [inventory lookups](../README.md#try-the-playground) in the Playground.

## Select public fields

When your existing function returns private fields, project the result before
validation, paging or disclosure to chat and MCP. The projection's return
annotation describes the public result.

```python
from agent_inside import tool

def public_names(rows) -> list[str]:
    return [row["name"] for row in rows]

@tool(enabled=True, to_model_output=public_names, paginate=True)
def inventory(*, context):
    """List wines in the current shop."""
    return context.shop.inventory()
```

Calling `inventory` in your own application still returns the original rows.
With paging enabled, a small first result is unchanged. For larger results,
collect the JSON text excerpts using `nextCursor` with the same filters.
Discard older excerpts when `restarted` is true. A page alone cannot establish
a total. Each call rechecks access and reads current data. For a native
cursor, omit `paginate`. An action can use `@tool(kind=ToolKind.ACTION, to_model_output=...)`
to select a public receipt string. For a projected action, return the same raw receipt shape under
`text` from `journal.reconcile` when completed. Both paths apply the same
projection. Without one, reconciliation must return public text.

## Draft a change

```python
from agent_inside import Agent, ToolKind, tool

@tool(kind=ToolKind.PROPOSAL)
def edit(guests: int):
    """Propose a party size for the user to review."""

def draft_agent(model):
    return Agent(model, tools=[edit])
```

A reviewed proposal returns `result.proposal` with `name` and `args`.
The function describes the form and is never executed. Render the draft
in your app. A write still requires its own authorization and approval.
