# Implementing approval · Python

An action can start in chat or in a form. Both produce an offer that the user can inspect before the app saves anything.

## Define an action

Here `context` is your authenticated booking service. Its `quote` method returns a private `revision`, a `summary` and the proposed `changes` without saving anything.

```python
from typing import Literal, TypedDict
from agent_inside import tool

class Receipt(TypedDict):
    status: Literal["completed"]
    text: str

def preview(guests: int, *, context):
    return context.quote(guests)

def lookup(*, context, action_id):
    return context.receipt(action_id)

@tool(enabled=lambda booking: booking.can_change, preview_in_chat=preview, reconcile=lookup)
def update(guests: int, *, context, revision, action_id) -> Receipt:
    """Change the number of guests on my booking"""
    return context.change(guests, revision, action_id)

booking_tools = [update]
```

At commit, `change` must check access and the quoted revision and apply each action ID at most once. After a lost reply, `receipt` [checks the outcome](../concepts/recovery.md#verify-the-receipt). See the [full pricing example](../../test/booking.py).

## From a question to a confirmed change

The model can request an estimate through `preview_in_chat`. Use `preview` when only the person confirming the change should see the offer. Both require [durable storage](../concepts/approval.md#what-the-host-guarantees). Use an async context manager yielding a row with `load` and `save`. See the [SQLite host](../../test/worker.py).

Show the quote. Pass the guest's next message as `guest_message`, then show any resulting offer in your confirmation UI. Save the thread ID in the authorized session and obtain fresh context on reopening.

```python
from agent_inside import Agent

agent = Agent(model, tools=booking_tools, storage=storage, version="booking-v1")
thread = agent.thread()
quote = await thread.run("What if I changed my booking to four?", context=context)
# Only on the guest’s next message, after displaying the quote
offer = await thread.run(guest_message, context=context)

reopened = agent.thread(id=thread.id)
result = await reopened.restore(context=context)

if result.interrupt:
    approved = await confirm_in_app(result.interrupt)
    result = await reopened.resume(action_id=result.action_id, approved=approved, context=context)
if result.action_status == "completed":
    context.receipt(result.action_id)
```

Bind the decision to the action ID on screen. If the terms change, show the new preview and wait for another decision. [Restore a lost reply](../concepts/recovery.md) before offering a retry.

In Python actions, `action_id` is a keyword-only host argument alongside `context` and `revision`. Give a separate business field a distinct name in the tool and map it to the existing function.

## Draft a change in an existing form

The user can edit a suggested value before asking for a preview. A model with no tools fills the form. A separate agent with no model proposes the edited action.

Reuse the input schema only if validation preserves the editable values. Otherwise use a plain form schema and apply the transformation once, at proposal time.

```python
from agent_inside import Agent

async def fill_draft(model, form):
    draft = await Agent(model).run(
        "Add two guests", ephemeral={"guests": 2}, output=update.inputs
    )
    if draft.output is not None:
        form.fill(draft.output.model_dump())

# On Review, with the edited form values
actions = Agent(tools=booking_tools, storage=storage, version="booking-v1")

async def review(form, context):
    return await actions.run({"name": "update", "args": form.values()}, context=context)
```

Call `await fill_draft(model, form)` to populate the form and `offer = await review(form, context)` on **Review**. Reopen the returned thread to resume or restore the offer. Show the full preview and wait for an explicit decision.

[Run the form example](../../test/direct.py) with `npm test`. It restores the edited offer and verifies that approval writes the change exactly once.

## Edit an offer and refresh the screen

To discard an offer and review edits, decline the displayed action ID first. A chat message alone leaves the offer pending. Use fresh context for each operation. The SDK captures the edited arguments when processing starts. Await or schedule the coroutine before further edits.

```python
if offer.interrupt and offer.thread_id:
    thread = actions.thread(id=offer.thread_id)
    discarded = await thread.resume(action_id=offer.action_id, approved=False, context=context)
    if discarded.action_status == "declined":
        next_offer = await review(form, context)
        # Display the new preview and wait for a separate decision.
```

## Keep the operation notice separate from chat

Use `finish_reason` for the turn and `action_status` for the write. [Check the outcome](../concepts/recovery.md) before showing success. If refreshing the record fails, retry only the read.

```python
if result.action_status == "completed":
    show_notice("Reservation updated.")
    render_booking(context.current())
```

See the [restart tests](../../test/journey.py) for recovery after a lost reply.
