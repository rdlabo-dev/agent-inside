# Preview, approve and recover changes

Start with an [editable form](#draft-a-change-in-an-existing-form) or a [chat request](#from-a-question-to-a-confirmed-change). Both need a [scoped store and a service that records receipts](#what-the-host-guarantees). The examples below are excerpts from async handlers. Your app supplies the form, authenticated context and storage.

## Draft a change in an existing form

A guest asks to add two seats to a booking for two. Give a model the visible count and reuse the action's input schema for the reply. The drafting agent has no tools. The separate form handler has no model, so saving an edit cannot trigger another generation. Show the validated draft of four in the form. The guest edits it to three and chooses **Review**.

Reuse an input schema only when validation preserves the editable values. If a schema transforms an input (for example, adding a host to a guest count), use a separate plain form schema for the draft. Apply the transformation once, when proposing the edited input.

### TypeScript form

```ts
import { createAgent } from '@agent-inside/core'
import { bookingTools } from './test/booking.ts'

const draft = await createAgent({ model }).run('Add two guests', {
  ephemeral: { guests: 2 }, output: bookingTools.update.inputSchema,
})
if (draft.output) form.fill(draft.output)

// On Review, with the edited form values
const actions = createAgent({ tools: bookingTools, storage, version: '1' })
const offer = await actions.run({ name: 'update', args: form.values() }, { context })
```

### Python form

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
actions = Agent(tools=booking_tools, storage=storage, version="1")

async def review(form, context):
    return await actions.run({"name": "update", "args": form.values()}, context=context)
```

Use the [TypeScript](../test/booking.ts) or [Python](../test/booking.py) booking tools. In Python put `test` on the module path. Call `await fill_draft(model, form)` to populate the form and `offer = await review(form, context)` when the guest selects **Review**. Running a named action starts a fresh thread. Reopen it with the returned thread ID to restore or resume the offer. Show its preview of three guests and the new price. No model runs during approval. Only resume after an explicit decision on that preview.

Run the [TypeScript](../test/direct.mjs) and [Python](../test/direct.py) examples with `./check.sh`. Both reopen the saved thread, restore the offer and verify that approval writes three guests exactly once.

## Edit an offer and refresh the screen

An app can keep the form editable while the store loads. A direct action captures its arguments when the SDK starts processing the call. In Python, await the call or schedule the coroutine before continuing. Use a fresh authorized context for each operation.

If the user explicitly chooses to discard the current offer and edit it, decline that offer first. A new chat message alone is ambiguous. Keep the original offer pending until the user makes a decision.

On **Discard and review edits**, use the original offer ID. A model-free thread supports `resume` and `restore`. Submit the edited values through the agent only after the decline succeeds.

```ts
if (offer.interrupt && offer.threadId) {
  const thread = actions.thread({ id: offer.threadId })
  const discarded = await thread.resume({ actionId: offer.actionId, approved: false }, { context })
  if (discarded.actionStatus === 'declined') {
    const next = await actions.run({ name: 'update', args: form.values() }, { context })
    // Display the new preview and wait for a separate decision.
  }
}
```

```python
if offer.interrupt and offer.thread_id:
    thread = actions.thread(id=offer.thread_id)
    discarded = await thread.resume(action_id=offer.action_id, approved=False, context=context)
    if discarded.action_status == "declined":
        next_offer = await review(form, context)
        # Display the new preview and wait for a separate decision.
```

## From a question to a confirmed change

| Goal | Entry point | What gets saved |
| --- | --- | --- |
| Ask once with read-only tools | `agent.run(question)` | No thread, even with storage configured |
| Keep talking | `thread.run(question)` | Conversation in memory, or in the configured store |
| Serve chat over HTTP | `agent.handle(...)` | A conversation when storage is configured |
| Propose an [edited form](#draft-a-change-in-an-existing-form) | `actions.run({ name, args })` on a model-free agent | A new thread for the proposal |

An agent with change tools requires storage and a contract version. Even a question sent through its `agent.run()` starts a new thread so approval and recovery can survive a restart.

Use `preview` for confirmation only. Choose `previewInChat` (Python `preview_in_chat`) when the model may also see the estimate. Both return a `revision` that identifies the target and its current state. The runtime keeps it private and passes it back to the tool as `revision` at execution.

Show the quote first. Pass their actual reply as `guestMessage` (Python `guest_message`). Never generate consent on their behalf. Save the thread ID in the authorized session. To reopen after a restart, use the saved ID and a fresh `context`. Your app supplies `model`, `storage` and the confirmation UI.

### TypeScript

[Booking tools](../test/booking.ts) · [SQLite host](../test/worker.mjs)

```ts
import { createAgent } from '@agent-inside/core'
import { bookingTools } from './test/booking.ts'

const agent = createAgent({ model, tools: bookingTools, storage, version: 'booking-v1' })
const thread = agent.thread()
const quote = await thread.run('What if I changed my booking to four?', { context })
// Only on the guest's next message, after displaying the quote
const offer = await thread.run(guestMessage, { context })

// On reopening, after the host authorizes the saved ID for this guest
const reopened = agent.thread({ id: thread.id })
let result = await reopened.restore({ context })

if (result.interrupt) {
  const approved = await confirmInApp(result.interrupt)
  result = await reopened.resume({ actionId: result.actionId, approved }, { context })
}
if (result.actionStatus === 'completed') await context.receipt(result.actionId)
```

### Python

[Booking tools](../test/booking.py) · [SQLite host](../test/worker.py). Run with `test` on the Python module path.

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

If the connection drops during a write, reopen the original thread and call `restore` again. Never resubmit the change to find out whether it succeeded. If the terms changed, display the new preview and wait for another decision. Bind each button to the action ID from the displayed result. Never fetch a newer ID on click. When `restore` returns a completed action, look up its receipt the same way. The ID alone does not establish success. The next saved turn replaces the previous decision.

In Python actions, `action_id` is a keyword-only host argument alongside `context` and `revision`. Give a separate business field a distinct name in the tool and map it to the existing function.

## Keep the operation notice separate from chat

Build the notice from the SDK result, outside the model's answer. Clear any previous notice when starting another request. Use `finishReason` (Python `finish_reason`) for the turn and `actionStatus` (`action_status`) for the write. A turn may finish normally after a lookup or a refusal.

| SDK result | Host display |
| --- | --- |
| `actionStatus` is `completed` | Confirm the change and refresh the record |
| `declined` or `not_executed` | Tell the user the change was not made |
| `finishReason` is `outcome_unknown` | Show that confirmation is pending and restore the original thread |
| An interrupt | Display the preview and ask for a decision |
| Anything else | Leave the success indicator off |

Only a confirmed action should trigger a success indicator. After a decision or recovery, refresh the view through the same authorized read the assistant uses.

```ts
if (result.actionStatus === 'completed') {
  showNotice('Reservation updated.')
  const current = await bookingTools.booking({}, { context })
  renderBooking(current)
}
```

```python
if result.action_status == "completed":
    show_notice("Reservation updated.")
    render_booking(booking(context=context))
```

Generated text and draft fields cannot prove that a write occurred. This includes prior messages that look like confirmations. Use history to understand references such as “that time”, then check current facts with the authorized service. If the refresh fails, retry the read. Never repeat the write to refresh the screen.

Keep the authenticated record in the host context. Scope the thread store to the owner and record, even when two records have identical labels and permissions. A screen switch must never retarget an existing approval.

See the [application journeys](../test/app-journeys.mjs) for full examples with synthetic records.

## What the host guarantees

- Use a fresh, authenticated context for each call. Scope the store and service to the authorized guest and resource. An ID and a matching tool list cannot establish identity.
- An action needs an exclusive thread lock, durable storage and a contract version. Change that version when the meaning of a stored operation changes. TypeScript uses `withLock`, `load` and `save`. Python uses an async context manager yielding a row with `load` and `save`. Each save must commit before it returns, even if a later step crashes. The SQLite fixtures separate the lock from the data transaction.
- Show the full interrupt, including warnings and expiry. The runtime sets a 15-minute deadline. Approval repeats the preview and compares revision, summary, changes and warnings. Changed terms require a fresh interrupt. A refusal closes the offer without dispatch.
- The business service must check current authority and the expected revision and enforce uniqueness of the action ID atomically. A successful callback must mean a committed change. Return `{status: "version_conflict"}` only if the service has ruled out any effect. Other ambiguous failures must raise. Success values are checked against the action's output schema.
- Every action supplies `reconcile` to look up a receipt using the same action ID. Report `completed` only with a matching receipt or `not_executed` only when the original operation can never commit. Missing or inconclusive evidence leaves the thread blocked with `outcome_unknown`. A crash after the claim and before dispatch can also require service-side resolution. Opening a thread never issues a second write.
- Restore returns the same result type as run and resume. Show the interrupt when present. A thread conflict means the saved state could not be reopened. Check the owner, authorized tools and contract version before using the original service to resolve the operation. An empty result cannot prove success. Check `actionStatus` or `action_status` for the confirmed decision. Opening the thread again repeats the last authorized receipt until a new turn replaces it. To show a public confirmation, return the same `{ status: 'completed', text }` receipt from execution and reconciliation. Both paths validate the receipt against the same output schema before publishing its text. Include both fields in that schema. Other successful results receive a generic confirmation. This message becomes part of the dialogue, so exclude private data. A repeated identical decision can return the most recent receipt. A stale or opposite decision cannot write.
