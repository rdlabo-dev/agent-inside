# Use an existing function · Python

<a id="what-is-a-tool"></a>

## Wrap a lookup

Suppose your restaurant already has this availability check.

```python
def find_tables(guests: int) -> list[str]:
    if guests < 1:
        raise ValueError("Expected a positive guest count")
    if guests > 6:
        return []
    return ["19:00", "20:00"] if guests <= 4 else ["20:00"]
```

Keep the booking rules there. Give the function a description and a typed wrapper with a docstring so chat and MCP can call it.

```python
from agent_inside import tool

@tool(enabled=True)
def tables(guests: int) -> list[str]:
    """Find tables tonight"""
    return find_tables(guests)

print(tables(4))  # ['19:00', '20:00']
```

## Check access with `enabled` and `context`

Availability is public. A booking belongs to a guest. Supply the guest’s permissions and lookup service from your app, so the caller only needs the booking ID.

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
print(get_booking("B42", context=context))  # {'guests': 2, 'total': 100}
```

The SDK passes your app’s `context` to `enabled` before running the lookup. With `can_view=False`, the call raises `PermissionError`. Declaring `context` after `*` keeps it separate from model arguments. Derive permissions from the authenticated request and recheck access in your service.

The same rule hides the tool from chat and MCP when access is denied. Use an authenticated service in place of the sample data.

<a id="what-is-an-action"></a>

## Ask before making a change

To change the booking, define a separate function with an `id` and a `preview` callback. The SDK calls this kind of tool an [action](approval.md#define-an-action) and requests approval by default. The [availability check in Quick Start](README.md) only reads data.

[Tool options and direct calls](../reference/python-tools.md)
