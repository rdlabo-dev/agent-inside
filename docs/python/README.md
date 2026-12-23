# Quick Start · Python

Find a table, then change a booking with the guest's approval. Both examples run locally without a model, API key or database.

```sh
python -m pip install agent-inside
```

The wheel supports standard CPython 3.12+ on Linux (glibc 2.17+, x86-64 or arm64), macOS arm64 and Windows x86-64.

## 1. Find a table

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

Four guests can choose either time. Six can only book at 20:00.

## 2. Check access with `enabled`

Save [booking.py](../../examples/python/booking.py) beside the lookup and run it in a terminal. The rest of this walkthrough shows excerpts from that file.

```sh
python booking.py
```

The lookup uses `enabled=True` for public access. For a private booking, the app decides who can request a change. Here is the permission check on our `update_booking` tool.

```python
@tool(id="booking.update", enabled=lambda guest: guest.can_change, preview=quote)
```

The first call asks for four guests without permission. The SDK stops before calling `preview`.

```text
Access denied | previews 0 | writes 0
```

The example then simulates granting access and repeats the same request. In your app, get `context` from the signed-in session.

```python
context.can_change = True
result = await update_booking(4, context=context, storage=storage)
```

## 3. Review the change with `preview`

The preview calculates the price at $50 per guest. The private `revision` lets the service check the booking again when saving.

```python
def quote(guests: int, *, context: Guest) -> dict[str, Any]:
    global previews
    previews += 1
    return {
        "revision": str(writes),
        "summary": "Change tonight’s booking?",
        "changes": {
            "guests": {"before": current_guests, "after": guests},
            "total": {"before": current_guests * price, "after": guests * price},
        },
    }
```

The script prints `result.summary` and `result.changes` along with the expiry and any warnings. Check the saved party size while the script waits.

```text
pending | 2 guests | writes 0
Change tonight’s booking?
2 guests ($100) to 4 guests ($200)
```

## 4. Decide in the terminal

Type `Approve` and press Enter. Run the file again and try `Reject`. Each run starts with the original booking.

| Input | Last line |
| --- | --- |
| `Approve` | `executed \| 4 guests \| writes 1` |
| `Reject` | `rejected \| 2 guests \| writes 0` |
| Anything else or EOF | `pending \| 2 guests \| writes 0` |

Inside the input loop, only an explicit choice sends a decision. It goes back to the same function with the ID of the offer you saw.

```python
if choice not in ("Approve", "Reject"):
    break
result = await update_booking(
    action_id=result.action_id,
    action="approve" if choice == "Approve" else "reject",
    context=context,
    storage=storage,
)
```

This example keeps one guest’s data in memory and runs calls sequentially. Exiting discards even a pending offer. For a real app, use [scoped storage and locking](approval.md#thread-storage) and verify permissions and terms at write time.

## 5. Try a price change

[Open the reservation in Playground](https://docs.rdlabo.dev/projects/agent-inside/playground/?demo=restaurant&scenario=reapproval&sdk=py). Choose **Approve** on the `$200` offer. The demo changes the price before the SDK checks the offer again. The tool (`booking.update`) and arguments (`{"guests":4}`) stay the same. The new `$220` total needs a fresh decision. Check the Inspector for zero writes, then choose **Approve $220** for one write or **Decline** for none. Neither decision calls a model.

## Reuse the lookup

With `tables` from step 1, a [configured model](models.md) for chat and the [MCP package](mcp.md) installed, register the same function in both places.

```python
from agent_inside import Agent
from agent_inside.mcp import create_mcp_server

agent = Agent(model, tools=[tables])
app = create_mcp_server("restaurant", version="1", tools=[tables],
                        allowed_hosts=["127.0.0.1:8000"])
```

[Tool options](tools.md) · [Run an agent](agent.md) · [Build an approval flow](approval.md) · [Serve MCP](mcp.md)
