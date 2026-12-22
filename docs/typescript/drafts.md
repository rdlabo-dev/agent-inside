# Preview, approve and recover changes

Start with an [editable form](#draft-a-change-in-an-existing-form) or a [chat request](#from-a-question-to-a-confirmed-change). Both need a [scoped store and a service that records receipts](../concepts/approval.md#what-the-host-guarantees). The examples below are excerpts from async handlers. Your app supplies the form, authenticated context and storage.

## Draft a change in an existing form

A guest asks to add two seats to a booking for two. Give a model the visible count and reuse the action's input schema for the reply. The drafting agent has no tools. The separate form handler has no model, so saving an edit cannot trigger another generation. Show the validated draft of four in the form. The guest edits it to three and chooses **Review**.

Reuse an input schema only when validation preserves the editable values. If a schema transforms an input (for example, adding a host to a guest count), use a separate plain form schema for the draft. Apply the transformation once, when proposing the edited input.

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

Running a named action starts a fresh thread. Reopen it with the returned thread ID to restore or resume the offer. Show its preview of three guests and the new price. No model runs during approval. Only resume after an explicit decision on that preview.

[Run the form example](../../test/direct.mjs) with `./check.sh`. It restores the offer and verifies that approval writes three guests exactly once.

## Edit an offer and refresh the screen

An app can keep the form editable while the store loads. A direct action captures its arguments when the SDK starts processing the call. Use a fresh authorized context for each operation.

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

## From a question to a confirmed change

Use `preview` for confirmation only. Choose `previewInChat` when the model may see a read-only estimate. Both return a private `revision` for the service to check at commit.

Show the quote first. Pass their actual reply as `guestMessage`. Never generate consent on their behalf. Save the thread ID in the authorized session. To reopen after a restart, use the saved ID and a fresh `context`. Your app supplies `model`, `storage` and the confirmation UI.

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
