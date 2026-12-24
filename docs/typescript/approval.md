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

Add `preview` to a tool. Your booking service calculates the new total without writing. Its quote includes a private revision and the changes the guest will see.

```json
{
  "revision": "1",
  "summary": "Change tonight's booking?",
  "changes": {
    "guests": { "before": 2, "after": 4 },
    "total": { "before": 100, "after": 200 }
  }
}
```

### Apply the approved change

Your app supplies the booking service as `context`. Define `updateBooking` in your booking module. Your UI supplies the confirmation dialog.

```ts
import { tool, type ThreadStorage, type ToolContext } from '@agent-inside/core'
import { confirmBookingChange } from './booking-ui'
import { z } from 'zod'
import type { Booking } from './booking-service'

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

### Build the confirmation dialog

Show the booking, changes, warnings and expiry to the authorized guest. Before opening the dialog, save the thread ID and displayed action ID in the guest’s session.

Have `confirmBookingChange` return `true` for Approve, `false` for Reject and `undefined` if the guest closes it. Closing leaves the offer pending.

### Approve or reject

```ts
export async function changePartySize(context: Booking, storage: ThreadStorage) {
  let result = await updateBooking({ guests: 4 }, { context, storage })
  while (result.status === 'pending') {
    const approved = await confirmBookingChange(result)
    if (typeof approved !== 'boolean') break
    result = await updateBooking({
      actionId: result.actionId,
      action: approved ? 'approve' : 'reject',
      context, storage,
    })
  }
  return result
}
```

### Restore a pending offer

After a page reload, use the saved thread ID and fresh permissions. Scope `storage` to the same guest and booking.

```ts
const saved = await updateBooking.restore(threadId, { context, storage })
```

If the result is `pending`, reopen the dialog with the saved offer. If there is no offer, check the booking before proposing another change.

### Set the approval window

Offers expire after 15 minutes by default. For five minutes, pass `approvalTimeoutMs: 5 * 60 * 1000` on the initial proposal. Restoring an offer keeps its deadline.

## Handle changed conditions

### Ask again when the price changes

The SDK previews the change again on approval. A different price or unavailable seat can invalidate the old offer. Include every material term in the revision. A new offer has a new action ID and requires a fresh decision.

### Let the guest edit the offer

Use the pending `offer` returned by the form below. Read `editedGuests` from the form. Reject the old offer before proposing the new count. A chat message alone leaves the offer pending.

```ts
if (offer.status === 'pending') {
  const discarded = await updateBooking({ actionId: offer.actionId, action: 'reject', context, storage })
  if (discarded.status !== 'rejected') throw new Error('Restore the original thread')
  offer = await updateBooking({ guests: editedGuests }, { context, storage })
  if (!offer.threadId) throw new Error('Missing thread')
}
```

If the decline fails or its outcome is unclear, stop and restore the original thread. After a new proposal, replace the saved thread ID in the authorized session and show the new offer. Use its ID for the next decision.

## Use the action in your app

Rebuild the authenticated context and select the guest’s storage on each request.

### Request approval from a form

On Review, pass only the edited guest count. Build decision options on the server. Never pass model output or a request body directly as options.

```ts
let offer = await updateBooking({ guests }, { context, storage })
if (!offer.threadId) throw new Error('Missing thread')
```

After the guest chooses Approve or Reject, use that choice as `approved`. If the result is pending again, show the new offer.

```ts
if (offer.status === 'pending') {
  const decision = await updateBooking({
    actionId: offer.actionId, action: approved ? 'approve' : 'reject', context, storage,
  })
  console.log(decision.status)
}
```

[Draft a change in an existing form](../reference/typescript-approval.md#draft-a-change-in-an-existing-form)

<a id="from-a-question-to-a-confirmed-change"></a>

### Request approval from chat

Use the model from [Agent](agent.md#create-a-chat). Keep the version and tool names stable across requests.

```ts
import { createAgent } from '@agent-inside/core'
import { updateBooking } from './booking'

const agent = createAgent({ model, tools: { updateBooking }, version: 'booking-v1' })
const chatResult = await agent.run('Change my booking to four.', { context, storage })
```

Show the offer only to the person deciding. To answer price questions as well, register a separate read that uses the same pricing rules as the action.

#### Confirm or decline

Use the same dialog. Return the displayed action ID and the explicit decision to the agent.

```ts
import { confirmBookingChange } from './booking-ui'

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

The host displays the offer. Register the same action with a storage factory and an approval callback.

```ts
import { createMcpServer } from '@agent-inside/mcp'
import { updateBooking } from './booking'
import { storageFor } from './database'
import { confirmBookingChange } from './mcp-ui'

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

Inside the write transaction, recheck the guest’s access, party size, availability and approved revision. If the revision changed and no write occurred, return `{ status: "version_conflict" }`. The SDK reports `not_executed`.

### Prevent duplicate writes

The SDK claims an approved action in storage before dispatch. Your service must also enforce a unique action ID within the authorized scope. Keep this check in the same transaction as the booking update.

### Save the receipt

Store the result alongside the booking change. A retry of the same action must return the original receipt. Keep the SDK’s [thread saves](storage.md#what-changes-on-each-save) separate from the business transaction.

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
