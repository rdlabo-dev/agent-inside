# Tool · Python

## What is a tool?

Decorate an app function with `@tool()` to check its arguments and result. You can call it directly, let a chat agent call it or expose it to an MCP client. All three paths use the same definition and access check.

## Define a tool to look up a booking

A guest wants to check the guest count and price of their booking. Start with one fixed booking for a local test. You only need the [Quick Start package](README.md#1-create-a-tool).

```python
from typing import TypedDict
from agent_inside import tool

class Booking(TypedDict):
    guests: int
    total: int

@tool()
def get_booking() -> Booking:
    """Get the guest count and total in dollars for my current booking."""
    return {"guests": 2, "total": 100}

print(get_booking())  # {'guests': 2, 'total': 100}
```

### Describe when to call the tool in its docstring

“My current booking” tells a model or MCP client when to choose this lookup over a search for available tables. Include units so callers can interpret the price.

### Define the arguments with parameter annotations

The SDK checks arguments against the annotated types before running your function. Here the guest already selected a booking in your app, so the caller supplies no arguments.

### Run your operation in the function body

Replace the fixed return value with your existing lookup. A synchronous read returns a value directly. Use `await` for an asynchronous read.

### Define the public result with a return annotation

The SDK validates the result against `Booking`. Return only the fields the caller may see. Keep staff notes and other private data out of the result.

## Control access

### Pass the selected booking in `context`

Your app authenticates the guest and selects the booking. Pass that information in [context](../guides/context.md) on each call. Keep the imports and `Booking` above and replace the rest of the example with the following snippets.

```python
from dataclasses import dataclass

@dataclass
class Guest:
    can_view: bool
    booking: Booking

context = Guest(can_view=True, booking={"guests": 2, "total": 100})
```

This guest is test data. In your app, derive permissions from the authenticated request and recheck access in your booking service.

### Check permission with `enabled`

The SDK passes the current context to `enabled`. Return `True` to allow access or `False` to deny it. Declare `context` after `*` so it stays separate from arguments supplied by the model.

```python
@tool(enabled=lambda guest: guest.can_view)
def get_booking(*, context: Guest) -> Booking:
    """Get the guest count and total in dollars for my current booking."""
    return context.booking
```

### How access differs by caller

| `enabled` | Direct read | Chat | MCP |
| --- | --- | --- | --- |
| Omitted | Allowed | Available | Registration fails |
| `True` | Allowed | Available | Available |
| `False` | Denied | Hidden | Hidden |
| Predicate | Allowed if true | Visible if true | Visible if true |

Use `enabled=True` for public data. For private data, keep the permission check even when the app hides the corresponding button.

## Use the same tool three ways

### Call the function directly

```python
print(get_booking(context=context))  # {'guests': 2, 'total': 100}
```

Try setting `can_view=False` on the guest. The call raises `PermissionError` before the function body runs. Restore access for the next examples.

### Let a chat agent call the tool

Use a [configured model](agent.md#ask-about-available-tables) and keep its client open while awaiting the call. Hosted models may incur charges. The reply should say the booking is for two guests.

```python
from agent_inside import Agent

agent = Agent(model, tools=[get_booking])
result = await agent.run("How many guests are on my booking?", context=context)
if result.status == "completed":
    print(result.output)
```

### Expose the tool to an MCP client

Install the [MCP dependencies](mcp.md). In your ASGI app, have authentication middleware set `request.state.guest` for each request. Replace the example host with your own.

```python
from agent_inside.mcp import create_mcp_server

app = create_mcp_server(
    "restaurant", version="1", tools=[get_booking],
    allowed_hosts=["example.org"], context=lambda request: request.state.guest,
)
```

Follow the [client example](mcp.md#what-the-client-sees) against your authenticated endpoint with the name `get_booking` and arguments `{}`. For the test guest, expect two guests and a total of $100.

## Request approval for a change

### What is an action?

To change the booking, define a separate function with an `id` and a `preview` callback. The SDK calls this kind of tool an action and requests approval by default. See the [booking change in Quick Start](README.md#3-preview-the-change). For an estimate alone, use a read.

### Distinguish the function name, `id` and `action_id`

| Identifier | Example | Purpose |
| --- | --- | --- |
| Function name | `update_booking` | The name a model or MCP client calls. |
| `id` | `"booking.update"` | Stable tool identifier. Required for actions and optional for reads. |
| `action_id` | `result.action_id` | Identifies one offer. Use the ID of the offer the guest reviewed. |

Keep names and IDs stable when reopening conversations. An agent or MCP server rejects duplicate IDs, including those on reads.

### Show the proposed change with `preview`

Compute the offer without writing. Return a `summary`, proposed `changes`, any `warnings` and a private `revision` covering every material term. For four guests at $200, include both the guest count and price in the revision.

Pass [storage scoped to the guest and booking](storage.md#access-control). If the price rises to $220 before approval, show the new offer and wait for a new decision.

### Apply the approved change in the function body

For an approved write, the SDK passes `revision` and `action_id`. Recheck access and the revision at commit and apply the change at most once per action ID. If the revision changed and nothing was written, return `{"status": "version_conflict"}`. The caller receives `{"status": "not_executed"}`.

See the [complete action definition](approval.md#define-an-action), [approval and reapproval](approval.md#call-an-action-as-a-function) and [recovery after an uncertain write](approval.md#recover-an-uncertain-write).

## API reference

### `@tool()` options and function annotations

| Property | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `id` | string | Actions | None | Stable identifier, unique within a registry. |
| `enabled` | Boolean or predicate | MCP | [By caller](#how-access-differs-by-caller) | Check the current caller’s context. |
| `preview` | Function | Actions | No approval step | Compute the [offer](approval.md#define-an-action) without writing. |
| `Docstring` | str | Chat and MCP | None | Explain when to call the tool. |
| `Parameter annotations` | Python types | Inputs | — | Validate arguments. Use parameter defaults for optional values. |
| `Return annotation` | Python type | Yes | — | Validate the public result. |

Pass the first three settings to the decorator. Use `inputs` to inspect the input model. See the [Python reference](../reference/python.md#tool).

### Arguments to the function and `preview`

The preview receives the named inputs and `context`. Declare injected `context`, `revision` and `action_id` as keyword-only parameters when used. Only approved writes receive the latter two values.

### Direct call options

Pass action controls by keyword. Enable DEBUG on the `agent_inside.tools` logger to trace direct reads and actions. Async handlers use Python task cancellation.

| Property | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `context` | App-defined | If needed | None | Current permissions and services. |
| `storage` | [Thread storage](storage.md) | Proposal, decision and restore | None | Scope to the caller and resource. |
| `version` | string | No | Tool’s `id` | Contract version for stored actions. |
| `preview` | Boolean | No | `True` | Request approval on a new proposal. |
| `approval_timeout_ms` | Integer | No | 900000 | Positive lifetime in milliseconds per offer. |
| `action_id` | string | Decision | — | Identify the pending offer. |
| `action` | string | Decision | — | `approve` or `reject`. |

### Direct call arguments and return values

Always await actions. Use the current authenticated `context` and the same scoped `storage` for a saved proposal, decision and restore.

#### Read

`get_booking(context=context)` returns the validated booking. Reads accept `context` when declared and keep the original sync or async calling convention.

#### Request approval

`await update_booking(4, context=context, storage=storage)` returns a [Result](agent.md#result). Display a `pending` offer. Submit JSON arguments. Validators can produce Pydantic models, dates, datetimes and finite decimals.

#### Approve or reject

`await update_booking(action_id=action_id, action="approve", context=context, storage=storage)` returns a [Result](agent.md#result). Omit the original arguments. Use `"reject"` to decline. A new `pending` result requires another decision. Only `executed` confirms a write.

#### Restore

`await update_booking.restore(thread_id, context=context, storage=storage)` takes the thread ID as its first argument. It returns the saved result or `None` when there is no current operation.

#### Execute immediately

The `preview` callback computes the offer. Only trusted host code may pass `preview=False` to skip approval when the app authorizes immediate execution. Give `revision` and `action_id` defaults and handle their absence. Omit `version` and `approval_timeout_ms`. The call returns validated output or `{"status": "not_executed"}`. Use [approval with storage](approval.md) for durable recovery.

### Schemas

For records, a [TypedDict](../../test/tools.py) can expose available times and prices while excluding private notes.

The SDK preserves Pydantic `Annotated` constraints, validators and serializers. Direct Python calls use parameter names and return validated Python values. Agent and MCP callers use the schema's input aliases and receive serialized results. Check existing annotations when upgrading, especially any validators or aliases that were previously ignored. Use side-effect-free validators and default factories. Approval can validate again when resuming.

Use one unique, nonblank string per input alias. For example, `quantity: Annotated[int, Field(validation_alias="units")]` accepts `quantity=2` in Python and `{"units": 2}` over MCP. Approval stores the original JSON and validates it again when approving the offer. Alias paths and choices are unsupported.

Keep the caller's `context` keyword-only. The SDK supplies it separately from model arguments.
