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
assert tables(4, storage=storage) == ["19:00", "20:00"]
assert tables(6, storage=storage) == ["20:00"]
assert tables(7, storage=storage) == []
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

A guest without permission can still check availability. The private lookup is hidden from chat and MCP and fails on direct calls.

```python
from dataclasses import replace

denied = replace(context, can_view=False)
try:
    get_booking("B42", context=denied, storage=storage)
except PermissionError:
    pass
else:
    raise AssertionError("Private booking was accessible")
```

In your app, derive permissions from the authenticated request. Check ownership in the booking service on every lookup.

## Use multiple tools

Register both tools with your [chat model](agent.md#create-a-chat) and MCP server. MCP requires an explicit `enabled` rule for each tool. Resolve the guest from the authenticated request on every call.

```python
from agent_inside import Agent
from agent_inside.mcp import create_mcp_server

tools = [tables, get_booking]
agent = Agent(model, tools=tools)

# In your chat handler
reply = await agent.run("How many guests on booking B42?", context=context, storage=storage)

# The app's authenticated_guest(request) returns a Guest for each MCP request.
app = create_mcp_server(
    "restaurant", version="1", tools=tools,
    context=authenticated_guest, allowed_hosts=["booking.example.com"],
)
```

Test with two accounts. Both should see `tables` in `tools/list`. Only the authorized guest should see the booking lookup. Also try a booking belonging to another guest and verify that your service refuses it.

<a id="what-is-an-action"></a>

### Separate lookups from changes

“How many people are on my booking?” calls the lookup. “Change it to four” calls a separate [action with a preview](approval.md#define-an-action).

[Tool options and direct calls](../reference/python-tools.md)
