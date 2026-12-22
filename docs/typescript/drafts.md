# Implementing approval · TypeScript

An action can start in chat or in a form. Both produce an offer that the user can inspect before the app saves anything.

These excerpts use [booking tools](../../test/booking.ts), an authenticated `context` and a [durable store](../concepts/approval.md#what-the-host-guarantees). The store implements `withLock`, `load` and `save`. Each save must commit before returning. See the [SQLite host](../../test/worker.mjs).

## From a question to a confirmed change

The guest can ask for a quote because this action uses `previewInChat`. Use `preview` when only the person confirming the change should see the offer. Both return a private `revision` that the service checks at commit.

Show the quote. Pass the guest's next message as `guestMessage`, then show any resulting offer in your confirmation UI. Save the thread ID in the authorized session and obtain fresh context on reopening.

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

Bind the decision to the action ID on screen. If the terms change, show the new preview and wait for another decision. [Restore a lost reply](../concepts/recovery.md) before offering a retry.

## Draft a change in an existing form

The user can edit a suggested value before asking for a preview. A model with no tools fills the form. A separate agent with no model proposes the edited action.

Reuse the input schema only if validation preserves the editable values. Otherwise use a plain form schema and apply the transformation once, at proposal time.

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
