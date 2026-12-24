# Approval · Python

> **Change tonight’s booking?**
>
> Guests · 2 → 4
>
> Total · $100 → $200
>
> **Approve** or **Reject**

If the total rises to $220 before approval, Agent Inside asks again. The booking stays at two until the guest accepts the new price.

[Try the price change without an API key](https://docs.rdlabo.dev/projects/agent-inside/playground/?demo=restaurant&scenario=reapproval&sdk=py)

<a id="thread-storage"></a>

## Define an action

### Preview the change

Try one booking in memory without a model. The guest has two seats at $50 each. The quote shows the old and new totals. Its private `revision` identifies the terms the guest saw.

```python
from typing import Annotated, Literal, TypedDict
from pydantic import Field
from agent_inside import memory_storage, tool

class Booking:
    can_change = True
    guests = 2
    total = 100
    price = 50
    writes = 0

    def quote(self, guests):
        total = guests * self.price
        return {
            "revision": f"{self.guests}:{self.total}:{guests}:{total}",
            "summary": "Change tonight's booking?",
            "changes": {
                "guests": {"before": self.guests, "after": guests},
                "total": {"before": self.total, "after": total},
            },
        }

    def change(self, guests, revision, action_id):
        if not action_id or not self.can_change:
            raise PermissionError
        if revision != self.quote(guests)["revision"]:
            return {"status": "version_conflict"}
        self.guests = guests
        self.total = guests * self.price
        self.writes += 1
        return {"status": "completed", "text": f"Booked for {guests}. Total ${self.total}."}
```

### Apply the approved change

Connect the quote to `preview` and the write to the handler. Only the guest count comes from the caller. The server selects the booking.

```python
type Guests = Annotated[int, Field(ge=1, le=4)]

class Receipt(TypedDict):
    status: Literal["completed"]
    text: str

def preview(guests: Guests, *, context):
    return context.quote(guests)

@tool(id="booking.update", enabled=lambda booking: booking.can_change, preview=preview)
def update_booking(guests: Guests, *, context, revision, action_id) -> Receipt:
    """Change the number of guests on my booking"""
    return context.change(guests, revision, action_id)
```

<a id="call-an-action-as-a-function"></a>

## Show the offer and collect a decision

### Ask again when the price changes

Simulate two separate clicks in a test. Raise the price after displaying the first offer.

```python
# Inside an async test
context = Booking()
storage = memory_storage()
initial = await update_booking(4, context=context, storage=storage)
assert initial.status == "pending"
print(initial.changes)  # Total $100 → $200

context.price = 55
revised = await update_booking(
    action_id=initial.action_id, action="approve", context=context, storage=storage,
)
assert revised.status == "pending"
assert revised.action_id != initial.action_id
assert context.writes == 0
print(revised.changes)  # Total $100 → $220
```

### Approve or reject

The first approval no longer applies. Only after the guest accepts $220 can the booking change.

```python
result = await update_booking(
    action_id=revised.action_id, action="approve", context=context, storage=storage,
)
assert result.status == "executed"
assert context.writes == 1
assert context.total == 220
```

Run the test again with a fresh booking and change the second decision to `reject`. Expect `rejected`, zero writes and the original $100 total.

## Use the action in your app

Replace the in-memory booking with your service and use [durable storage](storage.md#choose-a-storage-format). Rebuild the authenticated context and select the guest’s storage on each request.

### Build the confirmation dialog

Before opening the dialog, save the thread ID and displayed action ID in the guest’s session. Show the booking, changes, warnings and expiry. Closing the dialog leaves the offer pending.

### Request approval from a form

On Review, pass only the edited guest count. Build decision options on the server. Never pass model output or a request body directly as options.

```python
offer = await update_booking(guests, context=context, storage=storage)
if not offer.thread_id:
    raise ValueError("Missing thread")
```

On submission, load the saved `offer` from the guest’s session. Read the displayed action ID and `approved` from the form. If the result is pending again, save and display the new offer.

```python
if offer.status == "pending":
    if submitted_action_id != offer.action_id or not isinstance(approved, bool):
        raise ValueError("Review the current offer")
    decision = await update_booking(
        action_id=offer.action_id, action="approve" if approved else "reject",
        context=context, storage=storage,
    )
    print(decision.status)
```

[Draft a change in an existing form](../reference/python-approval.md#draft-a-change-in-an-existing-form)

### Let the guest edit the offer

Read `edited_guests` from the form. Reject the old offer before proposing the new count. A chat message alone leaves the offer pending.

```python
if offer.status == "pending":
    discarded = await update_booking(action_id=offer.action_id, action="reject", context=context, storage=storage)
    if discarded.status != "rejected":
        raise RuntimeError("Restore the original thread")
    offer = await update_booking(edited_guests, context=context, storage=storage)
    if not offer.thread_id:
        raise ValueError("Missing thread")
```

If the decline fails or its outcome is unclear, stop and restore the original thread. After a new proposal, replace the saved thread ID in the authorized session and show the new offer. Use its ID for the next decision.

### Restore a pending offer

After a page reload, use the saved thread ID and fresh permissions. Scope `storage` to the same guest and booking.

```python
saved = await update_booking.restore(thread_id, context=context, storage=storage)
```

If the result is `pending`, reopen the dialog with the saved offer. If there is no offer, check the booking before proposing another change.

### Set the approval window

Offers expire after 15 minutes by default. For five minutes, pass `approval_timeout_ms=5 * 60 * 1000` on the initial proposal. Restoring an offer keeps its deadline.

<a id="from-a-question-to-a-confirmed-change"></a>

### Request approval from chat

Use the model from [Agent](agent.md#create-a-chat). Keep the version and tool names stable across requests.

```python
from agent_inside import Agent

agent = Agent(model, tools=[update_booking], version="booking-v1")
chat_result = await agent.run("Change my booking to four.", context=context, storage=storage)
```

Show the offer only to the person deciding. To answer price questions as well, register a separate read that uses the same pricing rules as the action.

#### Confirm or decline

Have your dialog (`confirm_booking_change`) return a boolean for an explicit decision. Return `None` if closed. Ask again on each new offer.

```python
decision_result = chat_result
while decision_result.status == "pending":
    approved = await confirm_booking_change(decision_result)
    if not isinstance(approved, bool):
        break
    decision_result = await agent.run(
        action_id=decision_result.action_id, action="approve" if approved else "reject",
        context=context, storage=storage,
    )
```

If the price changes, the next preview has a new action ID. Never reuse the previous decision. Only `decision_result.status == "executed"` confirms a saved change.

### Request approval over MCP

Supply your host’s storage factory and confirmation dialog. The factory selects storage for the authenticated guest and booking.

```python
from agent_inside.mcp import create_mcp_server

version = "booking-v1"
app = create_mcp_server(
    "venue",
    tools=[update_booking],
    version=version,
    storage=storage_for,
    approve=confirm_booking_change,
    context=authenticated_guest,
    allowed_hosts=["example.org"],
)
```

Resolve the booking service in `authenticated_guest`. The callback receives `offer` and `context` as keywords. Record the tool ID, version, thread ID and action ID. Return a boolean only after the guest decides.

MCP asks once per request. If the total changes, the client receives a tool error. [Reopen the new offer in the host](../examples/python-mcp.md#recover-a-lost-reply).

## Save a change safely

### Check permissions and terms

In your booking service, lock the booking and pricing rows in one transaction. Include all material terms in the revision, including the booking identity, availability and fees. Before updating the booking, recheck the guest’s access, party size, availability and approved revision. If the revision changed and no write occurred, return `{"status": "version_conflict"}`. The SDK reports `not_executed`.

### Prevent duplicate writes

The SDK claims an approved action in storage before dispatch. Your service must also enforce a unique action ID within the authorized scope. Keep this check in the same transaction as the booking update.

### Save the receipt

Commit the receipt with the booking change. For example, on PostgreSQL, reserve a unique key before changing the booking in the same transaction.

```sql
INSERT INTO booking_changes (scope_id, action_id, booking_id)
VALUES ($1, $2, $3)
ON CONFLICT (scope_id, action_id) DO NOTHING
RETURNING action_id;
```

If no row returns, read the existing receipt for the authorized scope and booking and stop. Otherwise, update the booking and fill in the receipt before committing. Roll back the reservation on any failure.

Keep the SDK’s [thread saves](storage.md#what-changes-on-each-save) separate from the business transaction.

<a id="handle-the-outcome"></a>

## Recover after a disconnect

### If the reply is lost

Restore the original thread before retrying. Use `agent.restore` for chat and `update_booking.restore` for a form or MCP. For MCP, pass the server version. Show a pending offer again only to the authorized guest.

<a id="keep-the-operation-notice-separate-from-chat"></a>

### Show a confirmed change

Only `executed` confirms the write. Display its receipt separately from chat and reload the booking. If refreshing fails, retry only the read.

### Verify an uncertain outcome

For `outcome_unknown`, look up the saved action ID in your service. A missing receipt alone cannot rule out a write. Keep the change on hold until you can [verify the outcome](../guides/recovery.md#verify-the-receipt).

[Preview fields and decision options](../reference/python-approval.md)
