```python id=approval-booking
from dataclasses import dataclass
from typing import Literal

@dataclass
class Booking:
    id: str
    guests: int
    total: int
    price: int

@dataclass
class Context:
    booking: Booking
    permission: Literal["none", "readonly", "readwrite"]

booking = Booking(id="B42", guests=2, total=100, price=50)
```

<!-- text=approval-quote -->
First, define `quote()` to calculate the new total. It returns a dictionary with three keys.

<!-- text=approval-fields -->
| Key | Purpose |
| --- | --- |
| `summary` | A short description of the proposal for the confirmation dialog |
| `changes` | The guest count and price before and after the proposed change |
| `revision` | A string combining the booking ID with the old and new guest counts and totals. The ID distinguishes bookings with identical guest counts and prices |

```python id=approval-quote
def quote(booking: Booking, guests: int):
    total = guests * booking.price
    return {
        "revision": f"{booking.id}:{booking.guests}:{booking.total}:{guests}:{total}",
        "summary": f"Change booking {booking.id} for tonight?",
        "changes": {
            "guests": {"before": booking.guests, "after": guests},
            "total": {"before": booking.total, "after": total},
        },
    }
```

```python id=approval-inspect-quote
import json

print(json.dumps(quote(booking, 4), ensure_ascii=False, indent=2))
```

```json id=approval-quote-result
{
  "revision": "B42:2:100:4:200",
  "summary": "Change booking B42 for tonight?",
  "changes": {
    "guests": { "before": 2, "after": 4 },
    "total": { "before": 100, "after": 200 }
  }
}
```

<!-- text=approval-dialog -->
The opening dialog gets its question from the `summary` key and its guest counts and totals from `changes`.

```python id=approval-update-booking
from typing import Annotated, TypedDict
from pydantic import Field
from agent_inside import VersionConflictError, memory_storage, tool

type Guests = Annotated[int, Field(ge=1, le=4)]

class Receipt(TypedDict):
    status: Literal["completed"]
    text: str

def preview(guests: Guests, *, context: Context):
    return quote(context.booking, guests)

@tool(id="booking.update", enabled=lambda context: context.permission == "readwrite", preview=preview)
def update_booking(guests: Guests, *, context: Context, revision: str, action_id: str) -> Receipt:
    """Change the guest count on a booking."""
    if not revision or not action_id or context.permission != "readwrite":
        raise PermissionError("Approval and write access required")
    booking = context.booking
    current = quote(booking, guests)
    if revision != current["revision"]:
        raise VersionConflictError()
    booking.guests = guests
    booking.total = current["changes"]["total"]["after"]
    return {"status": "completed", "text": f"Guest count updated to {guests}. The total is ${booking.total}."}
```

<!-- text=approval-test -->
Use assertions to verify that the booking stays unchanged until the user approves the new price. Run the examples with `await` inside an async function.

```python id=approval-test-permissions
storage = memory_storage()
reader: Context = Context(booking, "readonly")
try:
    await update_booking(4, context=reader, storage=storage)
except PermissionError:
    pass
else:
    raise AssertionError("A read-only user was able to request a change")
assert (booking.guests, booking.total) == (2, 100)
```

```python id=approval-propose
context: Context = Context(booking, "readwrite")
initial = await update_booking(4, context=context, storage=storage)
assert initial.status == "pending"
assert (booking.guests, booking.total) == (2, 100)
print(initial.changes)  # Total $100 → $200
```

```python id=approval-reprice
booking.price = 55
revised = await update_booking(
    action_id=initial.action_id, action="approve", context=context, storage=storage,
)
assert revised.status == "pending"
assert revised.action_id != initial.action_id
assert (booking.guests, booking.total) == (2, 100)
print(revised.changes)  # Total $100 → $220
```

```python id=approval-approve
result = await update_booking(
    action_id=revised.action_id, action="approve", context=context, storage=storage,
)
assert result.status == "executed"
assert (booking.guests, booking.total) == (4, 220)
```

```python id=approval-reject
result = await update_booking(
    action_id=revised.action_id, action="reject", context=context, storage=storage,
)
assert result.status == "rejected"
assert (booking.guests, booking.total) == (2, 100)
```

```python id=approval-form-offer
storage = memory_storage()
context: Context = Context(booking, "readwrite")
guests = 4

offer = await update_booking(guests, context=context, storage=storage)
if not offer.thread_id:
    raise ValueError("Missing thread ID")
```

```python id=approval-form-decision
if offer.status == "pending":
    if submitted_action_id != offer.action_id or not isinstance(approved, bool):
        raise ValueError("Review the current proposal")
    decision = await update_booking(
        action_id=offer.action_id, action="approve" if approved else "reject",
        context=context, storage=storage,
    )
    if decision.status == "pending":
        offer = decision
    print(decision.status)
```

```python id=approval-chat-agent
from openai import AsyncOpenAI
from agent_inside import Agent
from agent_inside.providers import create_openai

storage = memory_storage()
context: Context = Context(booking, "readwrite")
client = AsyncOpenAI()
model = create_openai(client)("gpt-4.1")
agent = Agent(model, tools=[update_booking], version="booking-v1")
chat_result = await agent.run("Change my booking to four guests.", context=context, storage=storage)
```

```python id=approval-chat-decide
async def decide(result, confirm_booking_change):
    while result.status == "pending":
        approved = await confirm_booking_change(result)
        if not isinstance(approved, bool):
            break
        result = await agent.run(
            action_id=result.action_id, action="approve" if approved else "reject",
            context=context, storage=storage,
        )
    return result
```

```python id=approval-chat-result
try:
    chat_decision = await decide(chat_result, confirm_booking_change)
    if chat_decision.status == "executed":
        print(chat_decision.output)
finally:
    await client.close()
```

```python id=approval-mcp-server
from agent_inside.mcp import create_mcp_server

version = "booking-v1"

def create_booking_server(storage_for, approve, authenticated_guest):
    return create_mcp_server(
        "restaurant", version=version, tools=[update_booking],
        storage=storage_for, approve=approve,
        context=authenticated_guest, allowed_hosts=["booking.example.com"],
    )
```

<!-- text=approval-server -->
Pass both functions to `create_booking_server()` along with `authenticated_guest`, a function that returns a `Context` for each authenticated request. The `approve` callback receives `offer` and `context` as keyword arguments.

```python id=approval-mcp-review
async def review_booking(thread_id: str, context: Context, storage_for, confirm_offer):
    access = {"context": context, "storage": storage_for(context), "version": version}
    result = await update_booking.restore(thread_id, **access)
    while result.status == "pending":
        approved = await confirm_offer(result)
        if not isinstance(approved, bool):
            break
        result = await update_booking(
            action_id=result.action_id, action="approve" if approved else "reject", **access,
        )
    return result
```

```python id=approval-edit
if offer.status == "pending":
    discarded = await update_booking(
        action_id=offer.action_id, action="reject", context=context, storage=storage,
    )
    if discarded.status != "rejected":
        raise RuntimeError("Restore the original thread")
    offer = await update_booking(edited_guests, context=context, storage=storage)
    if not offer.thread_id:
        raise ValueError("Missing thread ID")
```

```python id=approval-restore
pending_offer = await update_booking.restore(thread_id, context=context, storage=storage)
if pending_offer.status == "pending":
    print(pending_offer.summary, pending_offer.changes)
```

```diff id=approval-timeout
- offer = await update_booking(guests, context=context, storage=storage)
+ offer = await update_booking(guests, context=context, storage=storage, approval_timeout_ms=5 * 60 * 1000)
```

<!-- text=approval-receipt -->
In the dictionary returned by the function, set `text` to the confirmation message and `status` to `completed`. Include both keys in the output schema. Keep private details out of the confirmation. The SDK saves up to 16 KiB of UTF-8 text in the conversation. For blank or longer messages it saves “Action completed.” and the write remains complete.

```python id=approval-recover
saved = await update_booking.restore(thread_id, context=context, storage=storage)
print(saved.status)
```

<!-- text=approval-expiry -->
After a proposal expires, `update_booking.restore()` may return a result with `status` set to `None`. If the outcome is unclear, [check the original operation](../../docs/python/approval.md#check-an-operation-with-an-unknown-outcome).

<!-- text=approval-summary -->
With the preview and update logic defined on `update_booking`, forms, AI chat and MCP all use the same pricing logic and check the same approved terms.
