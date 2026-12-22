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

A read returns data. An action proposes a change and waits for [approval](drafts.md).

| Option | Purpose |
| --- | --- |
| `preview` | Show the change to the person deciding. |
| `preview_in_chat` | Also let the model request a read-only estimate. |
| `reconcile` | Look up the receipt by action ID if the reply is lost. |

Choose one preview option and supply `reconcile`. See the [action definition](drafts.md#define-an-action) and [Python reference](../api/python.md#tool).
