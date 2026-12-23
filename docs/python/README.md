# Quick Start · Python

Build a booking tool and use it **in your app**, **in chat** and **through MCP**.

## 1. Create a tool

How much would a table for four cost at $50 per guest? Start with a price estimate. No model or API key required.

```sh
python -m pip install agent-inside
```

<!-- quickstart python -->

```python
from agent_inside import tool

@tool()
def quote(guests: int) -> str:
    """Estimate the booking total."""
    return f"${guests * 50}"

print(quote(4))  # $200
```

The same function returns `$100` for two guests.

## 2. Control access with `enabled`

Suppose only guests who can change the booking may see this quote. Add a rule that checks the signed-in guest.

```diff
- @tool()
- def quote(guests: int) -> str:
+ @tool(enabled=lambda guest: guest.can_change)
+ def quote(guests: int, *, context) -> str:
```

Your app passes the signed-in guest’s permissions with `context=context`. If `can_change` is `False`, the SDK raises `PermissionError: Access denied` before calling your function.

## 3. Add a preview before saving

> Change my booking from two guests to four.

Turn the estimate into an action. Keep the access check. Give the action a stable `id` and use `preview` to show what will change.

The remaining snippets use your [booking service](approval.md#define-an-action) as `context`. `context.quote` returns the offer. `context.change` rechecks access and the approved revision, saves once per action ID and returns a receipt.

```diff
- @tool(enabled=lambda guest: guest.can_change)
- def quote(guests: int, *, context) -> str:
-     """Estimate the booking total."""
-     return f"${guests * 50}"
+ from typing import Literal, TypedDict

+ class Receipt(TypedDict):
+     status: Literal["completed"]
+     text: str

+ def preview(guests, *, context):
+     return context.quote(guests)
+ @tool(id="booking.update", enabled=lambda guest: guest.can_change, preview=preview)
+ def update_booking(guests: int, *, context, revision, action_id) -> Receipt:
+     """Change the number of guests on my booking."""
+     return context.change(guests, revision, action_id)
```

| | Current | Proposed |
| --- | ---: | ---: |
| Guests | 2 | 4 |
| Total | $100 | $200 |

## 4. Call the tool directly

A form already knows the guest count. Pass it to `update_booking` with [storage scoped to the guest](approval.md#thread-storage).

```python
result = await update_booking(4, context=context, storage=storage)
```

While `result.status` is `pending`, display `result.summary`, `result.changes`, any warnings and the expiry. Only after the guest chooses **Approve**, send the displayed offer’s ID.

```python
result = await update_booking(
    action_id=result.action_id, action="approve", context=context, storage=storage
)
```

Send `reject` if the guest declines. If you get another `pending` result, display the new offer and wait for a fresh decision with its new `action_id`.

## 5. Use the tool in chat

With a [configured model](agent.md), the agent gets the party size from the guest’s message.

```python
from agent_inside import Agent

agent = Agent(model, tools=[update_booking], version="booking-v1")
result = await agent.run("Change my booking to four.", context=context, storage=storage)
```

[Try it in Playground](https://docs.rdlabo.dev/projects/agent-inside/playground/?demo=restaurant&scenario=reapproval&sdk=py). Choose **Approve** on the `$200` offer. The demo raises the price to `$220` before the SDK rechecks the offer. The tool and arguments stay the same. The guest approved `$200`, so **Writes** stays at 0. Choose **Approve $220** to save once or **Decline** to keep the original booking.

## 6. Expose the tool over MCP

An MCP client supplies the arguments. Your [host app](mcp.md#approve-a-change-in-the-host) supplies scoped storage and asks the guest to decide.

```python
from agent_inside.mcp import create_mcp_server

server = create_mcp_server(
    "restaurant", version="booking-v1", tools=[update_booking],
    storage=storage_for, approve=confirm_booking_change,
    context=authenticated_guest, allowed_hosts=["example.org"],
)
```

`authenticated_guest` resolves the current guest from the request. Your app implements the storage and confirmation callbacks.

[Tool options](tools.md) · [Approval and storage](approval.md) · [Runtime support](../README.md#runtime-support)
