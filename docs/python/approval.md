# Implementing approval · Python

Use a thread when you want the SDK to pause for approval and recheck the offer. A form can call the same action you register for chat and MCP.

Actions request approval by default. Pass scoped `storage` to the function or agent. Only set `preview=False` in trusted host code when the app authorizes immediate execution.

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

@tool(id="booking.update", enabled=lambda booking: booking.can_change, preview=preview)
def update(guests: Guests, *, context, revision, action_id) -> Receipt:
    """Change the number of guests on my booking"""
    return context.change(guests, revision, action_id)

booking_tools = [update]
```

The tool ID `booking.update` stays fixed. Each thread offer gets its own `action_id` and carries the approved `revision`.

If `revision` or `action_id` has no default, `preview=False` raises `TypeError` before execution.
For agent and MCP actions, declare `context`, `revision` and `action_id` as keyword-only parameters. Map any business field named `action_id` to a distinct tool argument.

At commit, `change` must check access, party size and the approved revision and save at most once per action ID, all atomically.

## Thread storage

Use durable storage for approval. Here `db` is your app's database adapter, already scoped to the authenticated owner and booking. These example methods store snapshots as JSON text.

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

Set `version` to identify the stored contract. Change it when saved operations take on a different meaning.

## Call an action as a function

Pass raw JSON values using Python parameter names. For a nested Pydantic model, pass the original dictionary so each preview validates the same input once. Use unique string validation aliases. The wrapper reserves `approve`, `reject`, `storage`, `version`, `preview` and `approval_timeout_ms` for host options. It also rejects the former parameters `hash` and `expected_version`. Use a field alias for a matching wire name. Pass the decision back to the same function with fresh authenticated context and storage scoped to the same guest.

```python
result = await update(4, context=context, storage=storage)
while result.status == "pending":
    if await confirm_in_app(result):
        result = await update(approve=result.action_id, context=context, storage=storage)
    else:
        result = await update(reject=result.action_id, context=context, storage=storage)
```

If the price changes, show the new terms and collect a new decision. The function uses its tool ID as the default contract version. If you set `version`, pass the same value on review, decision and `update.restore`.

## Request approval from a form

On **Review**, pass only the edited business fields. Build decision options in the authenticated host after an explicit choice. Never forward a request body or model output as options. The action ID identifies an offer and grants no authority.

```python
offer = await update(form.values()["guests"], context=context, storage=storage)
if not offer.thread_id:
    raise ValueError("Missing thread")
```

Save the thread ID and displayed action ID in the authorized session. Use the [function above](#call-an-action-as-a-function) for decisions. The built-in chat handler accepts chat requests. A form can use its own route without a model.

### Set the approval window

Offers expire after **15 minutes** by default. For a five-minute window, pass `approval_timeout_ms=5 * 60 * 1000`
alongside `context` in `update`, `agent.run` or the host's `handle` options. Use a positive whole number of milliseconds.
Set the window on the proposal. A decision cannot change it.
The clock starts when the offer is issued. Restoring it keeps its deadline. If the terms change, the new offer gets
the same duration and requires a new decision. The next run uses the default unless you set it again.

### Edit an offer

To discard an offer and review edits, decline the displayed action ID first. A chat message alone leaves the offer pending. Use fresh context for each operation. The SDK captures the edited arguments when processing starts. Await or schedule the coroutine before further edits.

```python
if offer.status == "pending":
    discarded = await update(reject=offer.action_id, context=context, storage=storage)
    if discarded.status != "rejected":
        raise RuntimeError("Restore the original thread")
    offer = await update(form.values()["guests"], context=context, storage=storage)
    if not offer.thread_id:
        raise ValueError("Missing thread")
```

If the decline fails or its outcome is unclear, stop and restore the original thread. After a new proposal, replace the saved thread ID in the authorized session and [ask for a new decision](#confirm-or-decline).

<a id="from-a-question-to-a-confirmed-change"></a>

## Request approval from chat

For “What would four cost?”, register a [price lookup](../../test/booking.py) alongside the action. The model can request the price without creating an offer. Only the person deciding sees the approval preview.

Inside your async function, use the open model client and the authorized booking context.
```python
from agent_inside import Agent

agent = Agent(model, tools=booking_tools, version="booking-v1")
offer = await agent.run("Change my booking to four.", context=context, storage=storage)
```

## Request approval over MCP

[Collect the decision in the authenticated host](mcp.md#approve-a-change-in-the-host). Reuse the tools, storage and contract version. Save the thread and action IDs before asking the guest so the app can restore a changed offer or a lost reply.

## Confirm or decline

For a form, replace `agent.run` with `update` below. In chat, `confirm_in_app` is your UI. Show the target, changes, warnings and expiry. Wait for an explicit yes or no on each offer. Rebuild authenticated context for each request. Keep the displayed `action_id` with the thread ID for [recovery](../guides/recovery.md).

```python
result = offer
while result.status == "pending":
    approved = await confirm_in_app(result)
    result = await agent.run(**{"approve" if approved else "reject": result.action_id}, context=context, storage=storage)
```

If the price changes, the next preview has a new action ID. Never reuse the previous decision. Only `result.status == "executed"` confirms a saved change.

## Recover an uncertain write

After a disconnect, verify the guest and booking again and use fresh context. Use `update.restore` for a form or `agent.restore` for chat. Restore the saved thread before considering a retry.

```python
pending = await agent.restore(saved_thread_id, context=context, storage=storage)
```

If a preview is still pending, use the same decision loop with the restored result. For `outcome_unknown`, [check the original receipt](../guides/recovery.md#verify-the-receipt) before offering another change.

## Keep the operation notice separate from chat

Show success only for `executed`. If refreshing the record fails, retry only the read.

```python
if result.status == "executed":
    show_notice("Reservation updated.")
    render_booking(context.current())
```

## Draft a change in an existing form

The user can edit a suggested value before asking for a preview. A model with no tools fills the form. The form calls the function directly with the edited values.

Reuse the input schema only if validation preserves the editable values. Otherwise use a plain form schema and apply the transformation once, at proposal time.

```python
from agent_inside import Agent

async def fill_draft(model, form):
    draft = await Agent(model).run(
        "Add two guests", ephemeral={"guests": 2}, output=update.inputs
    )
    if isinstance(draft.output, update.inputs):
        form.fill(draft.output.model_dump())

await fill_draft(model, form)
```

## Further reading

[Storage and commit guarantees](../guides/approval.md#what-the-host-guarantees) · [Recovery](../guides/recovery.md)

[Pricing](../../test/booking.py) · [SQLite storage](../../test/worker.py) · [Form approval](../../test/direct.py) · [Restart tests](../../test/journey.py)
