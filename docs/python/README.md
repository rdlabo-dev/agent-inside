# Tool · Python

A read tool is a function you can call directly. Pass the same function to an [agent](agent.md) or an [MCP server](mcp.md) when you want another caller to use it.

```sh
python -m pip install agent-inside==0.3.0
```

The wheel supports standard CPython 3.12+ on Linux (glibc 2.17+, x86-64 or arm64), macOS arm64 and Windows x86-64.

## Read

Save this as `lookup.py` and run `python lookup.py`. No model or API key is required.

<!-- quickstart -->

```python
from agent_inside import tool

@tool(enabled=True)
def tables(guests: int) -> list[str]:
    """Find tables tonight"""
    if guests < 1:
        raise ValueError("Expected a positive guest count")
    return ["19:00", "20:00"] if guests <= 4 else ["20:00"]

times = tables(4)
print(", ".join(times))  # 19:00, 20:00
```

The lookup returns two times for four guests. For six, `tables(6)` returns only `["20:00"]`.

## @tool()

The function name becomes the tool name for chat and MCP.

| Definition | Purpose |
| --- | --- |
| Docstring | Tell the model when to use the tool. |
| Parameter annotations | Validate arguments supplied by the caller. |
| Return annotation | Validate the public result. |
| Function body | Call your service with validated arguments. |
| `enabled` | [Control access](#context-and-permissions) for each caller. |

## Schemas

For records, a [TypedDict](../../test/tools.py) can expose available times and prices while excluding private notes.

The SDK preserves Pydantic `Annotated` constraints, validators and serializers. Direct Python calls use parameter names and return validated Python values. Agent and MCP callers use the schema's input aliases and receive serialized results. Check existing annotations when upgrading, especially any validators or aliases that were previously ignored. Use side-effect-free validators and default factories. Approval can validate again when resuming.

Keep the caller's `context` keyword-only. The SDK supplies it separately from model arguments.

## Context and permissions

| `enabled` | Direct read | Chat | MCP |
| --- | --- | --- | --- |
| Omitted | Allowed | Available | Registration fails |
| `True` | Allowed | Available | Available |
| `False` | Denied | Hidden | Hidden |
| Predicate | Allowed if true | Visible if true | Visible if true |

Use `True` for public data. For private bookings, derive [`context`](../guides/context.md) from the signed-in guest and recheck access in your service.

```python
@tool(enabled=lambda ctx: ctx.allowed)
def booking(*, context) -> str:
    """Read my booking time"""
    return context.time

booking(context=context)
```

## Actions

Agents and MCP require approval for changes. Calling an action directly checks `enabled` and validates the input, then executes immediately by default.

| Option | Purpose |
| --- | --- |
| `id` | Give each action a stable ID such as `booking.update`. Reads may omit it. |
| `preview` | Show the change to the person deciding. |
| `preview_in_chat` | Also let the model request a read-only estimate. |
| `reconcile` | Look up the receipt by action ID if the reply is lost. |

Choose one preview option. Supply `reconcile` for agents and MCP. Each agent or MCP server rejects duplicate IDs, including IDs on reads. See the [action definition](approval.md#define-an-action) and [Python reference](../reference/python.md#tool).

Always await actions. Direct reads keep the original function’s sync or async calling convention.

Reserve `preview` and `hash` for the caller. When sharing a handler with an agent, give the keyword-only `revision` and `action_id` parameters defaults and handle their absence on direct calls.

## Preview and save on one endpoint

For a booking of one to four guests, use the same endpoint to show a price and save the change. Set preview mode on the server. Accept only the guest count and optional hash from the client. Your app supplies the authenticated booking.

```python
from typing import Annotated
from pydantic import Field
from agent_inside import tool

type Guests = Annotated[int, Field(ge=1, le=4)]

def quote(guests: Guests, *, context):
    return context.quote(guests)

@tool(id="booking.update", enabled=lambda booking: booking.can_change, preview=quote)
def update(guests: Guests, *, context) -> int:
    return context.save(guests)

async def submit(booking, guests, received_hash=None):
    return await update(guests, context=booking, preview=True, hash=received_hash)
```

### Preview

Return a nonblank `summary`, a nonblank private `revision` and a nonempty `changes` object from `quote`. Optional `warnings` are an array of strings. The serialized preview must fit in 16 KiB.

Call `await submit(booking, 4)`. Show the summary, changes and warnings in `preview`. Keep the returned `hash` for confirmation. The revision stays private.

Use JSON-compatible values after validation for direct previews. Agent and MCP actions also support typed Pydantic models, reconstructed from saved input on resume.

### Confirmation

The SDK computes `hash` by applying SHA-256 to the JSON array `[toolId, normalizedInput]` after input validation. Use the same SDK for both requests.

| Guest decision | Server call | Result |
| --- | --- | --- |
| Confirm four | `await submit(booking, 4, hash)` | Run `save` without another quote and return the validated result. |
| Edit to three | `await submit(booking, 3, hash)` | Show the new preview and ask again. |
| Cancel | No call | The booking stays unchanged. |

Preview mode passes normalized JSON to both callbacks. Use string keys and explicit arrays when order matters. Keep the success output distinct from `{preview, hash}`.

### Version conflicts

If the revision changed and nothing was written, return `{"status":"version_conflict"}`. The caller receives `{"status":"not_executed"}`. Get a fresh preview and ask again.

Direct calls supply no managed revision or action ID. Use [thread approval](approval.md) for durable recovery.
