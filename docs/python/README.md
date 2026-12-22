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

## Schemas

The SDK uses parameter annotations for inputs and the return annotation for the public result. The docstring describes the operation. For records, a [TypedDict](../../test/tools.py) can expose available times and prices while excluding private notes.

Keep the caller's `context` keyword-only. The SDK supplies it separately from model arguments.

## Context and permissions

Anyone can ask for public opening times. Only the signed-in guest should see their own booking. Pass the guest’s authorized booking details through `context`.

```python
@tool(enabled=lambda ctx: ctx.allowed)
def booking(*, context) -> str:
    """Read my booking time"""
    return context.time

booking(context=context)
```

Derive `context` from the authenticated request. Set `enabled` explicitly for MCP and reserve `enabled=True` for public data. Recheck access in the business service when the operation runs.

## Actions

A read returns data. An action proposes a change and waits for [approval](drafts.md).

| Option | Purpose |
| --- | --- |
| `preview` | Show the change to the person deciding. |
| `preview_in_chat` | Also let the model request a read-only estimate. |
| `reconcile` | Look up the receipt by action ID if the reply is lost. |

Choose one preview option. Check the approved revision at commit. See the [booking implementation](../../test/booking.py) and [Python reference](../api/python.md#tool).
