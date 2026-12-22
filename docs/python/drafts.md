# Preview, approve and recover changes

Start with an [editable form](#draft-a-change-in-an-existing-form) or a [chat request](#from-a-question-to-a-confirmed-change). Both need a [scoped store and a service that records receipts](../concepts/approval.md#what-the-host-guarantees). The examples below are excerpts from async handlers. Your app supplies the form, authenticated context and storage.

## Draft a change in an existing form

A guest asks to add two seats to a booking for two. Give a model the visible count and reuse the action's input schema for the reply. The drafting agent has no tools. The separate form handler has no model, so saving an edit cannot trigger another generation. Show the validated draft of four in the form. The guest edits it to three and chooses **Review**.

Reuse an input schema only when validation preserves the editable values. If a schema transforms an input (for example, adding a host to a guest count), use a separate plain form schema for the draft. Apply the transformation once, when proposing the edited input.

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

Put `test` on the module path. Call `await fill_draft(model, form)` to populate the form and `offer = await review(form, context)` on **Review**. Running a named action starts a fresh thread. Reopen it with the returned thread ID to restore or resume the offer. Show its preview of three guests and the new price. No model runs during approval. Only resume after an explicit decision on that preview.

[Run the form example](../../test/direct.py) with `./check.sh`. It restores the offer and verifies that approval writes three guests exactly once.

## Edit an offer and refresh the screen

An app can keep the form editable while the store loads. A direct action captures its arguments when the SDK starts processing the call. Await the call or schedule the coroutine before continuing. Use a fresh authorized context for each operation.

If the user explicitly chooses to discard the current offer and edit it, decline that offer first. A new chat message alone is ambiguous. Keep the original offer pending until the user makes a decision.

On **Discard and review edits**, use the original offer ID. A model-free thread supports `resume` and `restore`. Submit the edited values through the agent only after the decline succeeds.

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

Show the quote first. Pass their actual reply as `guest_message`. Never generate consent on their behalf. Save the thread ID in the authorized session. To reopen after a restart, use the saved ID and a fresh `context`. Your app supplies `model`, `storage` and the confirmation UI.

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
