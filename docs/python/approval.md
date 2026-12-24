# Ask for approval · Python

A guest wants to change a booking. Show the offer before saving it.

> **Change tonight’s booking?**
>
> Guests · 2 → 4
>
> Total · $100 → $200
>
> **Approve** or **Reject**

If the price goes up to $220 before the guest approves, Agent Inside returns a new offer. The booking stays unchanged until the guest accepts the new price.

[Try the price change without an API key](https://docs.rdlabo.dev/projects/agent-inside/playground/?demo=restaurant&scenario=reapproval)

<a id="thread-storage"></a>

## Define an action

Define `update_booking` and call it from a form handler. Your app provides the booking service in `context`, the `confirm_booking_change` dialog and the guest’s scoped `storage`.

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

Call the action with four guests. If a new offer comes back, show it and wait for a fresh decision.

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

With an unchanged offer, approval writes once. Rejection leaves the booking unchanged.

Pass the decision back to the same function with fresh authenticated context and storage scoped to the same guest.

Your `booking_ui` module displays the offer and waits for the guest. Return `True` for Approve, `False` for Reject, or `None` if the guest closes the dialog. Keep the [thread and action IDs](../guides/recovery.md) in the authorized session. This example stays in one session. Across requests, rebuild `context` and `storage` for each decision.

When saving, check permissions, party size and the approved revision together. Save at most once per action ID. See [commit and recovery rules](../reference/python-approval.md#check-the-approved-terms-when-saving).

## Request approval from a form

Use the [booking action](#define-an-action) with the guest count from your own form (`guests`). On Review, pass only the edited business fields. Build decision options in the authenticated host after an explicit choice. Never forward a request body or model output as options. The action ID identifies an offer and grants no authority.

```python
offer = await update_booking(guests, context=context, storage=storage)
if not offer.thread_id:
    raise ValueError("Missing thread")
```

Save the thread ID and displayed action ID in the authorized session. Run the decision handler only after the guest chooses Approve or Reject. Here `approved` is the boolean from that choice. A new pending offer requires a fresh choice.

```python
if offer.status == "pending":
    decision = await update_booking(
        action_id=offer.action_id, action="approve" if approved else "reject",
        context=context, storage=storage,
    )
    print(decision.status)
```

[Edit an offer or draft a change in an existing form](../reference/python-approval.md#editing-a-form)

<a id="from-a-question-to-a-confirmed-change"></a>

## Request approval from chat

Inside your async function, use the open model client and the authorized booking context. Set `version` when creating an agent with actions and pass scoped `storage` on every call. Keep the same version and registered names when reopening a conversation. Running it with a hosted model may incur charges.

```python
from agent_inside import Agent
from booking import update_booking

agent = Agent(model, tools=[update_booking], version="booking-v1")
chat_result = await agent.run("Change my booking to four.", context=context, storage=storage)
```

Show the offer only to the person deciding. To answer price questions as well, register a separate read that uses the same pricing rules as the action.

### Confirm or decline

Submit the decision for `chat_result` to the same agent. Your UI supplies `confirm_booking_change`. It saves the thread ID and displayed `action_id` for [recovery](../guides/recovery.md), shows the target, changes, warnings and expiry, and waits for an explicit yes or no. Return `True` to approve or `False` to reject. Any other value, including `None` when the guest closes the dialog, leaves the offer pending.

This example runs in one authenticated session. Across requests, rebuild the guest’s context and scoped storage for each decision.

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

[Try a price change in Playground](https://docs.rdlabo.dev/projects/agent-inside/playground/?demo=restaurant&scenario=reapproval&sdk=py). Approving the $200 offer triggers a simulated price change to $220. The booking stays at two guests until the guest accepts the new total.

## Request approval over MCP

[Collect the decision in the authenticated host](mcp.md#approve-a-change-in-the-host). Reuse the tools, storage and contract version. Save the thread and action IDs before asking the guest so the app can restore a changed offer or a lost reply.

## Handle the outcome

<a id="keep-the-operation-notice-separate-from-chat"></a>

### Show a confirmed change

When the status is `executed`, show a confirmation separately from the chat transcript and reload the booking from your service. If refreshing fails, retry only the read. For `rejected` or `not_executed`, leave the booking unchanged. A new `pending` result needs a fresh decision.

### If the reply is lost

[Check the original operation](../guides/recovery.md#restore-the-operation) before asking the guest to try again. If the saved result is `pending`, show that offer and collect a fresh decision. For `outcome_unknown`, verify the service’s receipt before retrying.

[Preview fields, timeouts and decision options](../reference/python-approval.md)
