# Quick Start · Python

Build a booking tool and use it **in your app**, **in chat** and **through MCP**.

## 1. Create a tool

A booking for two costs `$100`. Change it to four at `$50` per guest. This example updates only a local variable. No model or API key required.

```sh
python -m pip install agent-inside
```

<!-- quickstart python -->

```python
from agent_inside import tool

booking = {"guests": 2}

def total(guests: int) -> int:
    return guests * 50

@tool(
    id="booking.update",
)
def update_booking(guests: int) -> str:
    """Change the number of guests on my booking."""
    booking["guests"] = guests
    return f"${total(guests)}"

result = update_booking(4)
print(result)  # $200
```

The tool updates the booking immediately and returns the new total. Its `id` stays the same when you add approval.

## 2. Control access with `enabled`

Who can change this booking? Let `enabled` check the guest’s permission before the tool runs.

```diff
  @tool(
      id="booking.update",
+     enabled=lambda guest: guest.can_change,
  )
- def update_booking(guests: int) -> str:
+ def update_booking(guests: int, *, context) -> str:
```

Your app supplies the signed-in guest as `context`.

```diff
- result = update_booking(4)
+ result = update_booking(4, context=context)
```

If `context.can_change` is `False`, the SDK raises `PermissionError: Access denied` and the booking stays unchanged.

## 3. Preview the change

Even an authorized guest may want to see the new total first. Add `preview` to the same tool. The code that updates the booking stays the same.

```diff
+ def preview(guests, *, context):
+     return {
+         "revision": str(booking["guests"]),
+         "summary": "Change my booking?",
+         "changes": {"guests": guests, "total": total(guests)},
+     }

  @tool(
      id="booking.update",
      enabled=lambda guest: guest.can_change,
+     preview=preview,
  )
```

Each of the three examples below starts with the same booking for two. The guest sees this offer before anything changes.

| | Current | Proposed |
| --- | ---: | ---: |
| Guests | 2 | 4 |
| Total | $100 | $200 |

For real bookings, [check the revision and save once per action ID](approval.md#define-an-action) in your service.

## 4. Call the tool directly

With `preview` in place, a form can request a change. Pass the guest count to `update_booking` with [storage scoped to the guest](approval.md#thread-storage).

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
