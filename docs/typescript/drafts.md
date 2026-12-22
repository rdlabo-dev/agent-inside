# Approval and recovery

An [editable form](#draft-a-change-in-an-existing-form) and a [chat request](#from-a-question-to-a-confirmed-change) both need a [scoped store and a service that records receipts](../concepts/approval.md#what-the-host-guarantees). The examples below are excerpts from async handlers. Your app supplies the form, authenticated context and storage.

## Draft a change in an existing form

A drafting agent fills an editable form without access to tools. A separate model-free agent proposes the guest’s edited values for approval. Reuse the action’s input schema only if validation preserves those values. Otherwise use a plain form schema and apply transforms once, when proposing the change.

```ts
import { createAgent } from '@agent-inside/core'
import { bookingTools } from './test/booking.ts'

const draft = await createAgent({ model }).run('Add two guests', {
  ephemeral: { guests: 2 }, output: bookingTools.update.inputSchema,
})
if (draft.output) form.fill(draft.output)

// On Review, with the edited form values
const actions = createAgent({ tools: bookingTools, storage, version: 'booking-v1' })
const offer = await actions.run({ name: 'update', args: form.values() }, { context })
```

Reopen the returned thread to resume or restore the offer. Show the full preview and wait for an explicit decision.

[Run the form example](../../test/direct.mjs) with `npm test`. It restores the edited offer and verifies that approval writes the change exactly once.

## Edit an offer and refresh the screen

To discard an offer and review edits, decline the displayed action ID first. A chat message alone leaves the offer pending. Use fresh context for each operation. The SDK captures the edited arguments when processing starts.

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

## From a question to a confirmed change

Use `preview` for confirmation only. Choose `previewInChat` when the model may see a read-only estimate. Both return a private `revision` for the service to check at commit.

Display the quote and pass the guest’s actual reply as `guestMessage`. Save the thread ID in the authorized session and rebuild `context` on reopening. The app supplies `model`, `storage` and the confirmation UI.

The store implements `withLock`, `load` and `save`. Each save must commit before it returns.

[Booking tools](../../test/booking.ts) · [SQLite host](../../test/worker.mjs)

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

If the reply is lost, [restore the original thread](../concepts/recovery.md) before retrying. If the terms changed, present the new offer and wait for a fresh decision. Always use the action ID displayed with the offer.

## Keep the operation notice separate from chat

Use `finishReason` for the turn and `actionStatus` for the write. [Check the outcome](../concepts/recovery.md) before showing success. If refreshing the record fails, retry only the read.

```ts
if (result.actionStatus === 'completed') {
  showNotice('Reservation updated.')
  const current = await bookingTools.booking({}, { context })
  renderBooking(current)
}
```

See the [application journeys](../../test/app-journeys.mjs) for full examples with synthetic records.
