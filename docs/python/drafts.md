# Implementing approval · Python

An action can start in chat or in a form. Both produce an offer that the user can inspect before the app saves anything.

## Define an action

Here `context` is your authenticated booking service. `quote(4)` calculates the change without saving it. Keep `revision` private and show the guest the summary and changes.

```json
{
  "revision": "1",
  "summary": "Change tonight's booking?",
  "changes": {
    "guests": { "before": 2, "after": 4 },
    "totalJPY": { "before": 10000, "after": 20000 }
  }
}
```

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

At commit, `change` must check access and the approved revision and save at most once per action ID, all atomically. On recovery, `receipt` returns the matching receipt, `not_executed` if the write can never commit, or `unknown` if the outcome is uncertain.

## Thread storage

Actions need durable storage. Here `db` is your app's database adapter, already scoped to the authenticated owner and booking. These example methods store snapshots as JSON text.

```python
import json
from contextlib import asynccontextmanager

@asynccontextmanager
async def storage(thread_id):
    class Row:
        async def load(self):
            data = await db.read_snapshot(thread_id)
            return None if data is None else json.loads(data)

        async def save(self, snapshot):
            await db.commit_snapshot(thread_id, json.dumps(snapshot))

    async with db.thread_lock(thread_id):
        yield Row()
```

The SDK passes a snapshot object to `save`. Return the decoded object from `load`, or `None` for a new thread. Hold an exclusive lock per thread across all workers. Each save must commit before returning, including the claim saved before the action runs. A single transaction around the whole lock would delay that commit.

## From a question to a confirmed change

Set `version` to identify the stored contract. Change it when saved operations take on a different meaning.

The model can request an estimate through `preview_in_chat`. Use `preview` when only the person confirming the change should see the offer.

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

Bind the decision to the action ID on screen. If the terms change, show the new preview and wait for another decision. If the reply is lost, restore the original thread before offering a retry.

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

Use `finish_reason` for the turn and `action_status` for the write. If refreshing the record fails, retry only the read.

```python
if result.action_status == "completed":
    show_notice("Reservation updated.")
    render_booking(context.current())
```

## Further reading

[Storage and commit guarantees](../concepts/approval.md#what-the-host-guarantees) · [Recovery](../concepts/recovery.md)

[Pricing](../../test/booking.py) · [SQLite storage](../../test/worker.py) · [Form approval](../../test/direct.py) · [Restart tests](../../test/journey.py)
