# Quick Start · Python

Define a tool once, then call it directly, from a chat agent or through an MCP server. All three use the same permission check and approval rules.

## 1. Create a tool

`@tool()` makes a Python function available to agents and MCP clients. The SDK uses the parameter and return annotations to check the arguments and result.

Here, a restaurant charges `$50` per guest. The example changes a booking from two guests to four without a model or API key. Create one store with `memory_storage()` for this guest and booking. Once you add `preview`, the store keeps the offer until the guest decides.

```sh
python -m pip install agent-inside
```

<!-- quickstart python -->

```python
from agent_inside import memory_storage, tool

storage = memory_storage()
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

Calling `update_booking` updates the booking immediately and returns `$200`. The next two steps add a permission check and a chance to review the price.

## 2. Control access with `enabled`

Use `enabled` to control who can run a tool. When calling the tool, your app can pass the signed-in user’s ID or permissions in `context`. The SDK calls `enabled` with that context.

```diff
  @tool(
      id="booking.update",
+     enabled=lambda guest: guest.can_change,
  )
- def update_booking(guests: int) -> str:
+ def update_booking(guests: int, *, context) -> str:
```

Return `True` to allow the call or `False` to deny it. For this local example, define `context` before the call. In your app, derive permissions from the authenticated guest.

```python
from types import SimpleNamespace

context = SimpleNamespace(can_change=True)
```

```diff
- result = update_booking(4)
+ result = update_booking(4, context=context)
```

If `can_change` is `False`, the direct call raises `PermissionError: Access denied` before the booking changes.

## 3. Preview the change

A guest may have permission to change a booking and still want to check the price. Add `preview` to pause for approval before the update runs.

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

Return a short `summary` and the proposed `changes` for the guest to review. The SDK uses the private `revision` to detect changes to the booking. Here, only the guest count can change.

Reset the booking to two guests. Pass the `storage` from step 1 so the SDK can save the offer until the guest decides.

With `preview`, the call becomes asynchronous. Run the updated call and later `await` examples inside an `async def` function.

```diff
- result = update_booking(4, context=context)
- print(result)  # $200
+ result = await update_booking(4, context=context, storage=storage)
+ print(result.status)  # pending
```

| | Current | Proposed |
| --- | ---: | ---: |
| Guests | 2 | 4 |
| Total | $100 | $200 |

For a real booking, include every condition that affects the offer in the revision. [Check it again when saving](approval.md#define-an-action) and write at most once per action ID.

## 4. Approve a direct tool call

When `result.status` is `pending`, the booking still has two guests. Show `result.summary`, `result.changes`, any warnings and the expiry. If the guest chooses Approve, pass the displayed offer’s `action_id` back to the same function.

```python
result = await update_booking(
    action_id=result.action_id, action="approve", context=context, storage=storage
)
```

Use `reject` if the guest declines. If `result.status` is `pending` again, show the new offer and wait for a fresh decision using its new `action_id`. Only `executed` confirms the update.

If the next request can reach another instance or the app can restart, [choose a shared or persistent store](storage.md#sharing-and-persistence).

## 5. Use the tool in chat

Start again with a booking for two. Register `update_booking` in `tools` so your [configured model](models.md#connect-a-model) can propose a guest count from a message. Reuse the same `context` and `storage`. Use the same `version` when reopening saved offers.

```python
from agent_inside import Agent

agent = Agent(model, tools=[update_booking], version="booking-v1")
chat_result = await agent.run("Change my booking to four.", context=context, storage=storage)
```

If `chat_result.status` is `pending`, [send the guest’s decision to `agent.run`](approval.md#confirm-or-decline) with that offer’s ID.

[Try it in Playground](https://docs.rdlabo.dev/projects/agent-inside/playground/?demo=restaurant&scenario=reapproval&sdk=py). Choose Approve on the `$200` offer. The demo raises the price to `$220` just before the SDK checks the offer again.

The tool and its arguments are unchanged. The new price still needs approval because the guest agreed to `$200`. The booking stays unchanged until the guest approves `$220`.

## 6. Expose the tool over MCP

With the booking back at two guests, register the same tool on an [MCP server](mcp.md#approve-a-change-in-the-host) so a client can request a booking change. The client supplies the guest count. MCP takes a function that returns the store. This demo serves just one guest. For multiple guests or bookings, [select the store from the authenticated caller’s context](storage.md#access-control) on every request.

```python
from agent_inside.mcp import create_mcp_server

server = create_mcp_server(
    "restaurant", version="booking-v1", tools=[update_booking],
    storage=lambda context: storage, approve=confirm_booking_change,
    context=authenticated_guest, allowed_hosts=["example.org"],
)
```

Your app supplies the callbacks. `authenticated_guest` identifies the caller and the MCP host calls `confirm_booking_change(*, offer, context)` to ask the guest for a decision. Return a boolean after an explicit choice.

[Tool options](tools.md) · [Storage](storage.md) · [Approval](approval.md) · [Runtime support](../README.md#runtime-support)
