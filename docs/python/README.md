# Quick Start · Python

Use Agent Inside 0.6.0 to find a table, control access and approve a booking change. No API key required.

## 1. Find a table

```sh
python -m pip install agent-inside==0.6.0
```

The wheel supports standard CPython 3.12+ on Linux (glibc 2.17+, x86-64 or arm64), macOS arm64 and Windows x86-64.

Save this as `lookup.py` and run `python lookup.py`.

<!-- quickstart python -->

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
print(", ".join(tables(6)))  # 20:00
```

You just called a **tool** like an ordinary function. Four guests have two options. Six can only book at 20:00.

## 2. Control access with `enabled`

Change `enabled=True` to `enabled=False` and run the file again. You’ll get `PermissionError: Access denied` before the lookup runs.

To allow signed-in guests, replace the decorator and function signature, keeping the body.

```python
@tool(enabled=lambda user: user["signed_in"])
def tables(guests: int, *, context: dict[str, bool]) -> list[str]:
```

Keep the tool definition and replace everything from `times =` onward. Here `context` stands in for the signed-in session your app supplies.

```python
context = {"signed_in": True}
times = tables(4, context=context)
print(", ".join(times))  # 19:00, 20:00
```

Change `"signed_in": True` to `"signed_in": False`. The same request for four guests is denied.

## 3. Preview a change

> Change my 19:00 booking from two guests to four.

Our restaurant has a second tool, `update_booking`. Its `preview` calculates what would change before the app saves anything.

| | Current | Proposed |
| --- | ---: | ---: |
| Guests | 2 | 4 |
| Total | $100 | $200 |

[Open this offer in Playground](https://docs.rdlabo.dev/projects/agent-inside/playground/?demo=restaurant&scenario=reapproval&sdk=py). The status is `pending` and **Writes** is 0.

Here’s the equivalent call in an app. These excerpts use the [booking example](approval.md). The app supplies the guest’s `context` and scoped `storage` to remember the offer.

```python
result = await update_booking(4, context=context, storage=storage)
```

## 4. Approve the offer

Choose **Approve** in Playground. The demo raises the total to $220 just before the SDK checks the offer again.

The tool and its arguments are unchanged. The guest approved $200, so the new price needs a fresh decision. **Writes** is still 0.

In your app, show `result.summary` and `result.changes` for the pending offer, including any warnings and the expiry. Only after the guest chooses **Approve**, send the displayed offer’s ID to the same function.

```python
result = await update_booking(
    action_id=result.action_id, action="approve", context=context, storage=storage
)
```

If `result.status` is `pending` again, show the new offer and wait for another choice. Use its new `action_id` for that decision. Send `reject` if the guest declines.

In Playground, choose **Approve $220** to see one write or **Decline** to keep the original booking.

## 5. Reuse the lookup (optional)

With the public `tables` from step 1, a [configured chat model](agent.md) and the [MCP adapter](mcp.md), both registrations use the same function.

```python
from agent_inside import Agent
from agent_inside.mcp import create_mcp_server

agent = Agent(model, tools=[tables])
server = create_mcp_server("restaurant", version="1", tools=[tables],
                           allowed_hosts=["127.0.0.1:8000"])
```

[Tool options](tools.md) · [Approval and storage](approval.md) · [Chat](agent.md) · [MCP](mcp.md)
