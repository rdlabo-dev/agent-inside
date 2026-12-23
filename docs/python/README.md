# Quick Start · Python

> Can we get a table for four tonight?

The restaurant app already has a function for finding tables. Wrap it with `@tool()` and you can call it directly or share it with chat and MCP.

```python
tables(4)  # ["19:00", "20:00"]
```

Two times are available. The guest already has a booking at 19:00.

> Change my 19:00 booking from two guests to four.

## Who can make the change?

`enabled` decides who can use each tool. Anyone can look up times. For a change, the app checks the signed-in guest’s permission.

| Tool | Access rule |
| --- | --- |
| Find a table | `enabled=True` |
| Change a booking | `enabled=lambda guest: guest.can_change` |

If the check fails, the SDK skips both the preview and the write.

## What will change?

The booking tool’s `preview` calculates what the guest would pay at $50 per person.

| | Current | Proposed |
| --- | ---: | ---: |
| Guests | 2 | 4 |
| Total | $100 | $200 |

The result is `pending`. The booking still has two guests. The guest can approve the offer or reject it.

## What if the price changes?

[Try it in Playground](https://docs.rdlabo.dev/projects/agent-inside/playground/?demo=restaurant&scenario=reapproval&sdk=py) without an API key. Choose **Approve** on the $200 offer. The demo changes the price to $220 just before the SDK checks the offer again.

**Approval applies to the offer the guest saw.** The tool and its input (four guests) stayed the same. The price changed, so the SDK asks again before writing. Choose **Approve $220** to save the change or **Decline** to keep the original booking.

<details>
<summary>Run the table lookup locally</summary>

```sh
python -m pip install agent-inside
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

</details>

[Define a tool](tools.md) · [Implement approval](approval.md) · [Add chat](agent.md) · [Serve MCP](mcp.md)
