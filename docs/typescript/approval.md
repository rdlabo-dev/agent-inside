# Approval · TypeScript

> **Change tonight’s booking?**
>
> Guests · 2 → 4
>
> Total · $100 → $200
>
> **Approve** or **Reject**

If the total rises to $220 before approval, Agent Inside asks again. The booking stays at two until the guest accepts the new price.

[Try the price change without an API key](https://docs.rdlabo.dev/projects/agent-inside/playground/?demo=restaurant&scenario=reapproval)

<a id="thread-storage"></a>

## Define an action

### Preview the change

Try one booking in memory without a model. The guest has two seats at $50 each. The quote shows the old and new totals. Its private `revision` identifies the terms the guest saw.

```ts
import { memoryStorage, tool, type ToolContext } from '@agent-inside/core'
import { z } from 'zod'

class Booking {
  canChange = true
  guests = 2
  total = 100
  price = 50
  writes = 0

  quote(guests: number) {
    const total = guests * this.price
    return {
      revision: JSON.stringify([this.guests, this.total, guests, total]),
      summary: "Change tonight's booking?",
      changes: {
        guests: { before: this.guests, after: guests },
        total: { before: this.total, after: total },
      },
    }
  }

  change(guests: number, revision: string | undefined, actionId: string) {
    if (!actionId || !this.canChange) throw new Error('Access denied')
    if (revision !== this.quote(guests).revision) return { status: 'version_conflict' as const }
    this.guests = guests
    this.total = guests * this.price
    this.writes++
    return { status: 'completed' as const, text: `Booked for ${guests}. Total $${this.total}.` }
  }
}
```

### Apply the approved change

Connect the quote to `preview` and the write to the handler. Only the guest count comes from the caller. The server selects the booking.

```ts
export const updateBooking = tool({
  id: 'booking.update',
  description: 'Change the number of guests on my booking',
  enabled: (booking: Booking) => booking.canChange,
  inputSchema: z.strictObject({ guests: z.int().min(1).max(4) }),
  outputSchema: z.object({ status: z.literal('completed'), text: z.string() }),
  preview({ guests }, { context }: ToolContext<Booking>) {
    return context.quote(guests)
  },
  execute({ guests }, { context, revision, actionId }) {
    if (!actionId) throw new Error('Approval required')
    return context.change(guests, revision, actionId)
  },
})
```

<a id="call-an-action-as-a-function"></a>

## Show the offer and collect a decision

### Ask again when the price changes

Simulate two separate clicks in a test. Raise the price after displaying the first offer.

```ts
import assert from 'node:assert/strict'

const context = new Booking()
const storage = memoryStorage()
const initial = await updateBooking({ guests: 4 }, { context, storage })
assert.equal(initial.status, 'pending')
console.log(initial.changes) // Total $100 → $200

context.price = 55
const revised = await updateBooking({
  actionId: initial.actionId, action: 'approve', context, storage,
})
assert.equal(revised.status, 'pending')
assert.notEqual(revised.actionId, initial.actionId)
assert.equal(context.writes, 0)
console.log(revised.changes) // Total $100 → $220
```

### Approve or reject

The first approval no longer applies. Only after the guest accepts $220 can the booking change.

```ts
const result = await updateBooking({
  actionId: revised.actionId, action: 'approve', context, storage,
})
assert.equal(result.status, 'executed')
assert.equal(context.writes, 1)
assert.equal(context.total, 220)
```

Run the test again with a fresh booking and change the second decision to `reject`. Expect `rejected`, zero writes and the original $100 total.

## Use the action in your app

Replace the in-memory booking with your service and use [durable storage](storage.md#choose-a-storage-format). Rebuild the authenticated context and select the guest’s storage on each request.

### Build the confirmation dialog

Before opening the dialog, save the thread ID and displayed action ID in the guest’s session. Show the booking, changes, warnings and expiry. Closing the dialog leaves the offer pending.

### Request approval from a form

On Review, pass only the edited guest count. Build decision options on the server. Never pass model output or a request body directly as options.

```ts
let offer = await updateBooking({ guests }, { context, storage })
if (!offer.threadId) throw new Error('Missing thread')
```

On submission, load the saved `offer` from the guest’s session. Read the displayed action ID and `approved` from the form. If the result is pending again, save and display the new offer.

```ts
if (offer.status === 'pending') {
  if (submittedActionId !== offer.actionId || typeof approved !== 'boolean') {
    throw new Error('Review the current offer')
  }
  const decision = await updateBooking({
    actionId: offer.actionId, action: approved ? 'approve' : 'reject', context, storage,
  })
  console.log(decision.status)
}
```

[Draft a change in an existing form](../reference/typescript-approval.md#draft-a-change-in-an-existing-form)

### Let the guest edit the offer

Read `editedGuests` from the form. Reject the old offer before proposing the new count. A chat message alone leaves the offer pending.

```ts
if (offer.status === 'pending') {
  const discarded = await updateBooking({ actionId: offer.actionId, action: 'reject', context, storage })
  if (discarded.status !== 'rejected') throw new Error('Restore the original thread')
  offer = await updateBooking({ guests: editedGuests }, { context, storage })
  if (!offer.threadId) throw new Error('Missing thread')
}
```

If the decline fails or its outcome is unclear, stop and restore the original thread. After a new proposal, replace the saved thread ID in the authorized session and show the new offer. Use its ID for the next decision.

### Restore a pending offer

After a page reload, use the saved thread ID and fresh permissions. Scope `storage` to the same guest and booking.

```ts
const saved = await updateBooking.restore(threadId, { context, storage })
```

If the result is `pending`, reopen the dialog with the saved offer. If there is no offer, check the booking before proposing another change.

### Set the approval window

Offers expire after 15 minutes by default. For five minutes, pass `approvalTimeoutMs: 5 * 60 * 1000` on the initial proposal. Restoring an offer keeps its deadline.

<a id="from-a-question-to-a-confirmed-change"></a>

### Request approval from chat

Use the model from [Agent](agent.md#create-a-chat). Keep the version and tool names stable across requests.

```ts
import { createAgent } from '@agent-inside/core'

const agent = createAgent({ model, tools: { updateBooking }, version: 'booking-v1' })
const chatResult = await agent.run('Change my booking to four.', { context, storage })
```

Show the offer only to the person deciding. To answer price questions as well, register a separate read that uses the same pricing rules as the action.

#### Confirm or decline

Have your dialog (`confirmBookingChange`) return a boolean for an explicit decision. Return `undefined` if closed. Ask again on each new offer.

```ts
let decisionResult = chatResult
while (decisionResult.status === 'pending') {
  const approved = await confirmBookingChange(decisionResult)
  if (typeof approved !== 'boolean') break
  decisionResult = await agent.run({
    actionId: decisionResult.actionId,
    action: approved ? 'approve' : 'reject',
    context, storage,
  })
}
```

If the price changes, the next preview has a new action ID. Never reuse the previous decision. Only `decisionResult.status === 'executed'` confirms a saved change.

### Request approval over MCP

Supply your host’s storage factory and confirmation dialog. The factory selects storage for the authenticated guest and booking.

```ts
import { createMcpServer } from '@agent-inside/mcp'

const version = 'booking-v1'
const server = createMcpServer({
  name: 'venue', tools: { updateBooking }, version,
  storage: storageFor,
  async approve({ context, ...offer }) {
    return confirmBookingChange(offer, context)
  },
})
```

Pass the guest’s booking service to `server.handle` as `context`. Record the tool ID, version, thread ID and action ID. Return a boolean only after the guest decides.

MCP asks once per request. If the total changes, the client receives a tool error. [Reopen the new offer in the host](../examples/typescript-mcp.md#recover-a-lost-reply).

## Save a change safely

### Check permissions and terms

In your booking service, lock the booking and pricing rows in one transaction. Include all material terms in the revision, including the booking identity, availability and fees. Before updating the booking, recheck the guest’s access, party size, availability and approved revision. If the revision changed and no write occurred, return `{ status: "version_conflict" }`. The SDK reports `not_executed`.

### Prevent duplicate writes

The SDK claims an approved action in storage before dispatch. Your service must also enforce a unique action ID within the authorized scope. Keep this check in the same transaction as the booking update.

### Save the receipt

Commit the receipt with the booking change. For example, on PostgreSQL, reserve a unique key before changing the booking in the same transaction.

```sql
INSERT INTO booking_changes (scope_id, action_id, booking_id)
VALUES ($1, $2, $3)
ON CONFLICT (scope_id, action_id) DO NOTHING
RETURNING action_id;
```

If no row returns, read the existing receipt for the authorized scope and booking and stop. Otherwise, update the booking and fill in the receipt before committing. Roll back the reservation on any failure.

Keep the SDK’s [thread saves](storage.md#what-changes-on-each-save) separate from the business transaction.

<a id="handle-the-outcome"></a>

## Recover after a disconnect

### If the reply is lost

Restore the original thread before retrying. Use `agent.restore` for chat and `updateBooking.restore` for a form or MCP. For MCP, pass the server version. Show a pending offer again only to the authorized guest.

<a id="keep-the-operation-notice-separate-from-chat"></a>

### Show a confirmed change

Only `executed` confirms the write. Display its receipt separately from chat and reload the booking. If refreshing fails, retry only the read.

### Verify an uncertain outcome

For `outcome_unknown`, look up the saved action ID in your service. A missing receipt alone cannot rule out a write. Keep the change on hold until you can [verify the outcome](../guides/recovery.md#verify-the-receipt).

[Preview fields and decision options](../reference/typescript-approval.md)
