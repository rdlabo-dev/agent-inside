# Implementing approval · Python

The price estimate in Quick Start answers “How much for four?” Now the guest asks to change a booking from two people to four. Your app shows the new total before changing the booking. If the price changes while the guest is deciding, the SDK returns a new offer and waits for another decision.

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

## How approval works

1. Your action calculates the proposed change without writing. The SDK stores the offer and returns `pending` to the host.
2. Your app shows the terms and sends the guest’s explicit decision with the displayed action ID. Closing the dialog leaves the offer pending.
3. On approval the SDK checks the offer again. If the terms still match, your service checks the revision and applies the change once. Only `executed` confirms a write.

Actions request approval by default. Only set `preview=False` in trusted host code when the app authorizes immediate execution.

### Show the guest what will change

`context.quote(4)` calculates the change without saving it. Keep `revision` private. Show the guest the summary, changes and any warnings. Here `total` is in dollars. See [all preview fields](#preview-fields).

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

### Check the approved terms when saving

In this example you define `update_booking`. The SDK adds `update_booking.restore()` to read a saved offer or receipt. The tool ID `booking.update` stays fixed. Keep existing registration names when reopening saved threads. Each thread offer gets its own `action_id` and carries the approved `revision`.

If `revision` or `action_id` has no default, `preview=False` raises `TypeError` before execution.
For agent and MCP actions, declare `context`, `revision` and `action_id` as keyword-only parameters. Map any business field named `action_id` to a distinct tool argument.

At commit, `context.change` must check access, party size and the approved revision and save at most once per action ID, all atomically. If the revision changes at commit and the service confirms it wrote nothing, the handler can return `{"status": "version_conflict"}`. The SDK reports `not_executed` to the caller.

### Set the approval window

Offers expire after 15 minutes by default. For a five-minute window, pass `approval_timeout_ms=5 * 60 * 1000`
alongside `context` in `update_booking`, `agent.run` or the host's `handle` options. Use a positive whole number of milliseconds.
Set the window on the proposal. A decision cannot change it.
The clock starts when the offer is issued. Restoring it keeps its deadline. If the terms change, the new offer gets
the same duration and requires a new decision. The next run uses the default unless you set it again.

## Request approval in your app

Choose the path your guest is using. A form can call the function directly. Chat and MCP use the same definition with their own ways of collecting the decision.

### Call an action as a function

Pass raw JSON values using Python parameter names. For a nested Pydantic model, pass the original dictionary so each preview validates the same input once. Use unique string validation aliases. The wrapper reserves `action`, `action_id`, `storage`, `version`, `preview` and `approval_timeout_ms` for host options. It also rejects the former parameters `approve`, `reject`, `hash` and `expected_version`. Use a field alias for a matching wire name. Pass the decision back to the same function with fresh authenticated context and storage scoped to the same guest.

Your `booking_ui` module displays the offer and waits for the guest. Return `True` for Approve, `False` for Reject, or `None` if the guest closes the dialog. Keep the [thread and action IDs](../guides/recovery.md) in the authorized session. This example stays in one session. Across requests, rebuild `context` and `storage` for each decision.

If the price changes, show the new terms and collect a new decision. The function uses its tool ID as the default contract version. If you set `version`, pass the same value on review, decision and `update_booking.restore`.

### Request approval from a form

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

#### Edit an offer

When the guest edits the count, read `edited_guests` from your form. Decline the displayed action ID before proposing the new count. A chat message alone leaves the offer pending. Use fresh context for each operation. The SDK captures the edited arguments when processing starts. Await or schedule the coroutine before further edits.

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

#### Draft a change in an existing form

Here `form` is your app’s booking form. The user can edit a suggested value before asking for a preview. A model with no tools fills the form. The form calls the function directly with the edited values.

Reuse the input schema only if validation preserves the editable values. Otherwise use a plain form schema and apply the transformation once, at proposal time.

```python
from agent_inside import Agent
from booking import update_booking

async def fill_draft(model, form, storage):
    draft = await Agent(model).run(
        "Add two guests", storage=storage, ephemeral={"guests": 2}, output=update_booking.inputs
    )
    if isinstance(draft.output, update_booking.inputs):
        form.fill(draft.output.model_dump())

await fill_draft(model, form, storage)
```

<a id="from-a-question-to-a-confirmed-change"></a>

### Request approval from chat

Inside your async function, use the open model client and the authorized booking context. Set `version` when creating an agent with actions and pass scoped `storage` on every call. Keep the same version and registered names when reopening a conversation. Running it with a hosted model may incur charges.

```python
from agent_inside import Agent
from booking import update_booking

agent = Agent(model, tools=[update_booking], version="booking-v1")
chat_result = await agent.run("Change my booking to four.", context=context, storage=storage)
```

Show the offer only to the person deciding. To answer price questions as well, register a separate read that uses the same pricing rules as the action.

#### Confirm or decline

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

### Request approval over MCP

[Collect the decision in the authenticated host](mcp.md#approve-a-change-in-the-host). Reuse the tools, storage and contract version. Save the thread and action IDs before asking the guest so the app can restore a changed offer or a lost reply.

## Handle the outcome

<a id="keep-the-operation-notice-separate-from-chat"></a>

### Show a confirmed change

When the status is `executed`, show a confirmation separately from the chat transcript and reload the booking from your service. If refreshing fails, retry only the read. For `rejected` or `not_executed`, leave the booking unchanged. A new `pending` result needs a fresh decision.

### If the reply is lost

[Check the original operation](../guides/recovery.md#restore-the-operation) before asking the guest to try again. If the saved result is `pending`, show that offer and collect a fresh decision. For `outcome_unknown`, verify the service’s receipt before retrying.

## Approval reference

### Preview fields

Return these fields from the preview. The serialized offer must fit in 16 KiB.

| Property | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `revision` | string | Yes | — | Nonblank private version covering every material term. Check it again at commit. |
| `summary` | string | Yes | — | Nonblank description of the proposed change. |
| `changes` | Object | Yes | — | Nonempty public fields showing the effects. |
| `warnings` | List of strings | No | None | Show each warning before asking for a decision. |

### Decision and recovery options

Use the [direct call options](tools.md#direct-call-options) for functions and forms. For chat, see [decision arguments](agent.md#decisions) and [result fields](agent.md#result). For MCP, see [host approval](mcp.md#approve-a-change-in-the-host).

## Further reading

[Storage and commit guarantees](../guides/approval.md#what-the-host-guarantees) · [Recovery](../guides/recovery.md)

[Pricing](../../test/booking.py) · [SQLite storage](../../examples/storage/sqlite_store.py) · [Form approval](../../test/direct.py) · [Restart tests](../../test/journey.py)
