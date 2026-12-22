# Approval and recovery

An [editable form](#draft-a-change-in-an-existing-form) and a [chat request](#from-a-question-to-a-confirmed-change) both need a [scoped store and a service that records receipts](../concepts/approval.md#what-the-host-guarantees). The examples below are excerpts from async handlers. Your app supplies the form, authenticated context and storage.

## Draft a change in an existing form

A drafting agent fills an editable form without access to tools. A separate model-free agent proposes the guest’s edited values for approval. Reuse the action’s input schema only if validation preserves those values. Otherwise use a plain form schema and apply transforms once, when proposing the change.

```python
from agent_inside import Agent
from booking import booking_tools, update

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

Put `test` on the module path. Call `await fill_draft(model, form)` to populate the form and `offer = await review(form, context)` on **Review**. Reopen the returned thread to resume or restore the offer. Show the full preview and wait for an explicit decision.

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

## From a question to a confirmed change

Use `preview` for confirmation only. Choose `preview_in_chat` when the model may see a read-only estimate. Both return a private `revision` for the service to check at commit.

Display the quote and pass the guest’s actual reply as `guest_message`. Save the thread ID in the authorized session and rebuild `context` on reopening. The app supplies `model`, `storage` and the confirmation UI.

Use an async context manager yielding a row with `load` and `save`. Each save must commit before it returns.

[Booking tools](../../test/booking.py) · [SQLite host](../../test/worker.py). Run with `test` on the Python module path.

```python
from agent_inside import Agent
from booking import booking, booking_tools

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

If the reply is lost, [restore the original thread](../concepts/recovery.md) before retrying. If the terms changed, present the new offer and wait for a fresh decision. Always use the action ID displayed with the offer.

In Python actions, `action_id` is a keyword-only host argument alongside `context` and `revision`. Give a separate business field a distinct name in the tool and map it to the existing function.

## Keep the operation notice separate from chat

Use `finish_reason` for the turn and `action_status` for the write. [Check the outcome](../concepts/recovery.md) before showing success. If refreshing the record fails, retry only the read.

```python
if result.action_status == "completed":
    show_notice("Reservation updated.")
    render_booking(booking(context=context))
```

See the [restart tests](../../test/journey.py) for recovery after a lost reply.
