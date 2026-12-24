# Tool · Python

Decorate an app function with `@tool()` to check its arguments and result. You can call it directly, let a chat agent call it or expose it to an MCP client. All three paths use the same definition and access check.

<a id="what-is-a-tool"></a>

## Define a tool to look up a booking

A guest asks “How many people are on booking B42?” The caller supplies the booking ID. Your app supplies `context` with the guest’s permissions and authorized bookings, plus `storage` scoped to that guest. Here booking B42 has two guests and costs $100.

```python
from collections.abc import Callable
from dataclasses import dataclass
from typing import TypedDict
from agent_inside import tool

class Booking(TypedDict):
    guests: int
    total: int

@dataclass
class Guest:
    can_view: bool
    find_booking: Callable[[str], Booking]

@tool(id="booking.get", enabled=lambda guest: guest.can_view)
def get_booking(booking_id: str, *, context: Guest) -> Booking:
    """Get the guest count and total in dollars for a booking by ID."""
    return context.find_booking(booking_id)

print(get_booking("B42", context=context, storage=storage))  # {'guests': 2, 'total': 100}
```

### Identify the tool with `id`

`booking.get` identifies the same operation across requests. The ID is optional for a lookup and required for a tool that asks for approval. The function name gives the model and MCP client the name to call.

### Describe when to call the tool in its docstring

“by ID” tells a model or MCP client when to choose this lookup over a search for available tables. Include units so callers can interpret the price.

### Check access with `enabled` and `context`

The SDK passes your app’s `context` to `enabled` before running the lookup. With `can_view=False`, the call raises `PermissionError`. Declaring `context` after `*` keeps it separate from model arguments. Derive permissions from the authenticated request and recheck access in your service.

### Define the arguments with parameter annotations

The SDK checks arguments against the annotated types before running your function. The model sees `booking_id` as a required string. That helps it put “B42” in the right field when proposing a call.

### Define the public result with a return annotation

The built-in chat adapters include the return schema in the tool description. Seeing `guests` and `total` helps the model choose this tool for a headcount or price question. The SDK validates the result against `Booking`. Return only the fields the caller may see. Keep staff notes and other private data out of the result.

### Run your operation in the function body

Your app’s `find_booking` must look up the ID within the guest’s authorized bookings. A synchronous read returns a value directly. Use `await` for an asynchronous read.

## How access differs by caller

| `enabled` | Direct read | Chat | MCP |
| --- | --- | --- | --- |
| Omitted | Allowed | Available | Registration fails |
| `True` | Allowed | Available | Available |
| `False` | Denied | Hidden | Hidden |
| Predicate | Allowed if true | Visible if true | Visible if true |

Use `enabled=True` for public data. For private data, keep the permission check even when the app hides the corresponding button.

## Use the same tool three ways

### Call the function directly

`get_booking("B42", context=context, storage=storage)` separates the booking ID from the app’s trusted options. The example returns two guests and a total of $100.

### Let a chat agent call the tool

Use a [configured model](models.md#connect-a-model) and keep its client open while awaiting the call. Hosted models may incur charges. The reply should say the booking is for two guests.

```python
from agent_inside import Agent

agent = Agent(model, tools=[get_booking])
result = await agent.run("How many guests are on booking B42?", context=context, storage=storage)
if result.status == "completed":
    print(result.output)
```

### Expose the tool to an MCP client

Your authentication middleware sets `request.state.guest` on each request. Your app’s `storage_for` selects the guest’s store.

```python
from agent_inside.mcp import create_mcp_server

app = create_mcp_server(
    "restaurant", version="1", tools=[get_booking], storage=storage_for,
    allowed_hosts=["example.org"], context=lambda request: request.state.guest,
)
```

The client calls `get_booking` with `{"booking_id":"B42"}`. Only your host supplies `context` and the storage factory.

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

The [approval guide](approval.md#define-an-action) walks through the complete booking change, from the first offer to recovery.

## API reference

### `@tool()` options and function annotations

| Property | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `id` | string | Actions | None | Stable identifier, unique within a registry. |
| `Docstring` | str | Chat and MCP | None | Explain when to call the tool. |
| `enabled` | Boolean or predicate | MCP | [By caller](#how-access-differs-by-caller) | Check the current caller’s context. |
| `Parameter annotations` | Python types | Inputs | — | Validate arguments. Use parameter defaults for optional values. |
| `Return annotation` | Python type | Yes | — | Validate the public result. |
| `preview` | Function | Actions | No approval step | Compute the [offer](approval.md#define-an-action) without writing. |

Pass `id`, `enabled` and `preview` to the decorator. The function’s docstring and annotations supply the description and schemas. Use `inputs` to inspect the input model. See the [Python reference](../reference/python.md#tool).

### Arguments to `preview` and the function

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

`get_booking("B42", context=context, storage=storage)` returns the validated booking. Reads accept `context` when declared and keep the original sync or async calling convention. A direct read ignores optional `storage` unless your function declares it as an input. With `storage=`, static type checkers may miss invalid arguments or a missing `context`. Runtime validation still applies.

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
