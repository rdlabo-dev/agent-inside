# Tools · Python

<a id="what-is-a-tool"></a>

## Create a tool

### Wrap a lookup

Suppose your restaurant already has this availability check.

```python
def find_tables(guests: int) -> list[str]:
    if guests < 1:
        raise ValueError("Expected a positive guest count")
    if guests > 6:
        return []
    return ["19:00", "20:00"] if guests <= 4 else ["20:00"]
```

Use the description to tell chat and MCP when to call the function. The SDK reads the input and output types from the function annotations.

```python
from agent_inside import memory_storage, tool

@tool(enabled=True)
def tables(guests: int) -> list[str]:
    """Find tables tonight"""
    return find_tables(guests)
```

### Test the lookup without a model

On SDK 0.6.1, omit `storage` from direct lookups.

```python
storage = memory_storage()
print(tables(4, storage=storage))  # ['19:00', '20:00']
```

<a id="check-access-with-enabled-and-context"></a>

## Context and access control

### Pass a service to a tool

Only the booking ID comes from the caller. Your app supplies permissions and a service scoped to the signed-in guest through `context`.

```python
from collections.abc import Callable
from dataclasses import dataclass
from typing import TypedDict

class Booking(TypedDict):
    guests: int
    total: int

@dataclass
class Guest:
    can_view: bool
    find_booking: Callable[[str], Booking]

@tool(enabled=lambda guest: guest.can_view)
def get_booking(booking_id: str, *, context: Guest) -> Booking:
    """Get the guest count and total in dollars for a booking by ID."""
    return context.find_booking(booking_id)

context = Guest(can_view=True, find_booking=lambda _: Booking(guests=2, total=100))
print(get_booking("B42", context=context, storage=storage))  # {'guests': 2, 'total': 100}
```

### Share one access rule

Set `can_view` to `False`. Direct calls fail and the tool disappears from chat and MCP. MCP requires an explicit `enabled` rule, even for a public lookup.

In your app, derive permissions from the authenticated request. Check ownership in the booking service on every lookup.

## Use multiple tools

Register the public lookup and the private booking lookup together. Supply the same guest context when running the agent or serving an MCP request.

```python
tools = [tables, get_booking]
```

Pass `tools` to both the agent and MCP server. The caller can ask about availability without permission to read a private booking.

<a id="what-is-an-action"></a>

### Separate lookups from changes

“How many people are on my booking?” calls the lookup. “Change it to four” calls a separate [action with a preview](approval.md#define-an-action).

[Tool options and direct calls](../reference/python-tools.md)
