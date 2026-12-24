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

Add `preview` to a tool. Your booking service calculates the new total without writing. Its quote includes a private revision and the changes the guest will see.

```json
{
  "revision": "1",
  "summary": "Change tonight's booking?",
  "changes": {
    "guests": { "before": 2, "after": 4 },
    "total": { "before": 100, "after": 200 }
  }
}
```

### Apply the approved change

Your app supplies the booking service as `context`. Define `update_booking` in your booking module. Your UI supplies the confirmation dialog.

```python
from typing import Annotated, Literal, TypedDict
from pydantic import Field
from agent_inside import tool
from booking_ui import confirm_booking_change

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

### Build the confirmation dialog

Show the booking, changes, warnings and expiry to the authorized guest. Before opening the dialog, save the thread ID and displayed action ID in the guest’s session.

Have `confirm_booking_change` return `True` for Approve, `False` for Reject and `None` if the guest closes it. Closing leaves the offer pending.

### Approve or reject

```python
async def change_party_size(context, storage):
    result = await update_booking(4, context=context, storage=storage)
    while result.status == "pending":
        approved = await confirm_booking_change(result)
        if not isinstance(approved, bool):
            break
        result = await update_booking(
            action_id=result.action_id, action="approve" if approved else "reject",
            context=context, storage=storage,
        )
    return result
```

### Restore a pending offer

After a page reload, use the saved thread ID and fresh permissions. Scope `storage` to the same guest and booking.

```python
saved = await update_booking.restore(thread_id, context=context, storage=storage)
```

If the result is `pending`, reopen the dialog with the saved offer. If there is no offer, check the booking before proposing another change.

### Set the approval window

Offers expire after 15 minutes by default. For five minutes, pass `approval_timeout_ms=5 * 60 * 1000` on the initial proposal. Restoring an offer keeps its deadline.

## Handle changed conditions

### Ask again when the price changes

The SDK previews the change again on approval. A different price or unavailable seat can invalidate the old offer. Include every material term in the revision. A new offer has a new action ID and requires a fresh decision.

### Let the guest edit the offer

Use the pending `offer` returned by the form below. Read `edited_guests` from the form. Reject the old offer before proposing the new count. A chat message alone leaves the offer pending.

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

## Use the action in your app

Rebuild the authenticated context and select the guest’s storage on each request.

### Request approval from a form

On Review, pass only the edited guest count. Build decision options on the server. Never pass model output or a request body directly as options.

```python
offer = await update_booking(guests, context=context, storage=storage)
if not offer.thread_id:
    raise ValueError("Missing thread")
```

After the guest chooses Approve or Reject, use that choice as `approved`. If the result is pending again, show the new offer.

```python
if offer.status == "pending":
    decision = await update_booking(
        action_id=offer.action_id, action="approve" if approved else "reject",
        context=context, storage=storage,
    )
    print(decision.status)
```

[Draft a change in an existing form](../reference/python-approval.md#draft-a-change-in-an-existing-form)

<a id="from-a-question-to-a-confirmed-change"></a>

### Request approval from chat

Use the model from [Agent](agent.md#create-a-chat). Keep the version and tool names stable across requests.

```python
from agent_inside import Agent
from booking import update_booking

agent = Agent(model, tools=[update_booking], version="booking-v1")
chat_result = await agent.run("Change my booking to four.", context=context, storage=storage)
```

Show the offer only to the person deciding. To answer price questions as well, register a separate read that uses the same pricing rules as the action.

#### Confirm or decline

Use the same dialog. Return the displayed action ID and the explicit decision to the agent.

```python
from booking_ui import confirm_booking_change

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

The host displays the offer. Register the same action with a storage factory and an approval callback.

```python
from agent_inside.mcp import create_mcp_server
from booking import update_booking
from mcp_ui import confirm_booking_change
from database import storage_for
from auth import authenticated_guest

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

Inside the write transaction, recheck the guest’s access, party size, availability and approved revision. If the revision changed and no write occurred, return `{"status": "version_conflict"}`. The SDK reports `not_executed`.

### Prevent duplicate writes

The SDK claims an approved action in storage before dispatch. Your service must also enforce a unique action ID within the authorized scope. Keep this check in the same transaction as the booking update.

### Save the receipt

Store the result alongside the booking change. A retry of the same action must return the original receipt. Keep the SDK’s [thread saves](storage.md#what-changes-on-each-save) separate from the business transaction.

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
