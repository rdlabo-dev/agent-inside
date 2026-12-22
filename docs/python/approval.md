# Implementing approval · Python

Use a thread when you want the SDK to pause for approval and recheck the offer. Chat, MCP and a form using `agent.run(proposal)` all support this flow.

Calling the action directly runs the handler immediately by default. With [`preview=True`](README.md#preview-and-save-on-one-endpoint), a matching hash runs it without a fresh quote. Your app handles confirmation and recovery.

## Define an action

This booking accepts one to four guests. Here `context` is your authenticated booking service. `quote(4)` calculates the change without saving it. Keep `revision` private and show the guest the summary and changes.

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
from typing import Annotated, Literal, TypedDict
from pydantic import Field
from agent_inside import tool

type Guests = Annotated[int, Field(ge=1, le=4)]

class Receipt(TypedDict):
    status: Literal["completed"]
    text: str

def preview(guests: Guests, *, context):
    return context.quote(guests)

def lookup(*, context, action_id):
    return context.receipt(action_id)

@tool(id="booking.update", enabled=lambda booking: booking.can_change, preview_in_chat=preview, reconcile=lookup)
def update(guests: Guests, *, context, revision=None, action_id=None) -> Receipt:
    """Change the number of guests on my booking"""
    if revision is None and action_id is None:
        approval = context.approval
        revision, action_id = approval.revision, approval.action_id
    if not revision or not action_id:
        raise ValueError("Missing approval")
    return context.change(guests, revision, action_id)

booking_tools = [update]
```

The tool ID `booking.update` stays fixed. Each thread offer gets its own `action_id` and carries the approved `revision`. For a direct save, load both values from your app’s approval record for this guest, booking and input. Never derive them from the hash.

Keep `context`, `revision` and `action_id` keyword-only. Map any business field named `action_id` to a distinct tool argument.

At commit, `change` must check access, party size and the approved revision and save at most once per action ID, all atomically. On recovery, `receipt` returns the matching receipt, `not_executed` if the write can never commit, or `unknown` if the outcome is uncertain.

## Thread storage

Agent and MCP actions need durable thread storage. [Direct calls](README.md#preview-and-save-on-one-endpoint) do not. Here `db` is your app's database adapter, already scoped to the authenticated owner and booking. These example methods store snapshots as JSON text.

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

Inside your async function, use the open model client and the authorized booking context. Display the quote and wait for the next message. The reservation stays at two.

```python
from agent_inside import Agent

agent = Agent(model, tools=booking_tools, storage=storage, version="booking-v1")
thread = agent.thread()
quote = await thread.run("What would four guests cost?", context=context)
```

Only when the guest asks for a change, pass their message to the same thread.
`confirm_in_app` is your UI. Show the full preview and wait for an explicit yes or no each time.

```python
result = await thread.run("Change my booking to four.", context=context)
while result.interrupt:
    approved = await confirm_in_app(result.interrupt)
    result = await thread.resume(action_id=result.action_id, approved=approved, context=context)
```

If the price changes, the next preview has a new action ID. Never reuse the previous decision. Only `result.action_status == "completed"` confirms a saved change.

### Reopen after a lost reply

Save `thread.id` in the authorized session before showing an offer. After a disconnect, verify the guest and booking again and use fresh context. Restore the saved thread before considering a retry.

```python
reopened = agent.thread(id=saved_thread_id)
pending = await reopened.restore(context=context)
```

If a preview is still pending, use the same decision loop with `reopened` and the restored result. For `outcome_unknown`, [check the original receipt](../guides/recovery.md#verify-the-receipt) before offering another change.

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

[Storage and commit guarantees](../guides/approval.md#what-the-host-guarantees) · [Recovery](../guides/recovery.md)

[Pricing](../../test/booking.py) · [SQLite storage](../../test/worker.py) · [Form approval](../../test/direct.py) · [Restart tests](../../test/journey.py)
