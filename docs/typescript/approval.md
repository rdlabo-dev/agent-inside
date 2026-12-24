# Implementing approval · TypeScript

A guest wants to change a booking. Show the offer before saving it.

> **Change tonight’s booking?**
>
> Guests · 2 → 4
>
> Total · $100 → $200
>
> **Approve** or **Reject**

If the price goes up to $220 before the guest approves, Agent Inside returns a new offer. The booking stays unchanged until the guest accepts the new price.

[Try the price change without an API key](https://docs.rdlabo.dev/projects/agent-inside/playground/?demo=restaurant&scenario=reapproval)

<a id="thread-storage"></a>

## Define an action

Define `updateBooking` and call it from a form handler. Your app provides the `Booking` service, the `confirmBookingChange` dialog and the guest’s scoped `storage`.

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

## Show the offer and collect a decision

Call the action with four guests. If a new offer comes back, show it and wait for a fresh decision.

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

With an unchanged offer, approval writes once. Rejection leaves the booking unchanged.

## Show the guest what will change

`context.quote(4)` calculates the change without saving it. Keep `revision` private. Show the guest the summary, changes and any warnings. Here `total` is in dollars. See [all preview fields](../reference/typescript-approval.md#preview-fields).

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

### Check the approved terms when saving

In this example you define `updateBooking`. The SDK adds `updateBooking.restore()` to read a saved offer or receipt. The tool ID `booking.update` stays fixed. Keep existing registration names when reopening saved threads. Each thread offer gets its own `actionId` and carries the approved `revision`.

This handler requires an approved revision. A handler that supports immediate execution must handle the absence of both fields.

At commit, `context.change` must check access, party size and the approved revision and save at most once per action ID, all atomically. If the revision changes at commit and the service confirms it wrote nothing, the handler can return `{ status: 'version_conflict' }`. The SDK reports `not_executed` to the caller.

## Call an action as a function

Pass the decision back to the same function with fresh authenticated context and storage scoped to the same guest.

Your `booking-ui` module displays the offer and waits for the guest. Return `true` for Approve, `false` for Reject, or `undefined` if the guest closes the dialog. Keep the [thread and action IDs](../guides/recovery.md) in the authorized session. This example stays in one session. Across requests, rebuild `context` and `storage` for each decision.

If the price changes, show the new terms and collect a new decision. The function uses its tool ID as the default contract version. If you set `version`, pass the same value on review, decision and `updateBooking.restore`.

## Request approval from a form

Use the [booking action](#define-an-action) with the guest count from your own form (`guests`). On Review, pass only the edited business fields. Build decision options in the authenticated host after an explicit choice. Never forward a request body or model output as options. The action ID identifies an offer and grants no authority.

```ts
let offer = await updateBooking({ guests }, { context, storage })
if (!offer.threadId) throw new Error('Missing thread')
```

Save the thread ID and displayed action ID in the authorized session. Run the decision handler only after the guest chooses Approve or Reject. Here `approved` is the boolean from that choice. A new pending offer requires a fresh choice.

```ts
if (offer.status === 'pending') {
  const decision = await updateBooking({
    actionId: offer.actionId, action: approved ? 'approve' : 'reject', context, storage,
  })
  console.log(decision.status)
}
```

[Edit an offer or draft a change in an existing form](../reference/typescript-approval.md#editing-a-form)

<a id="from-a-question-to-a-confirmed-change"></a>

## Request approval from chat

Use your configured model and the authorized booking context. Set `version` when creating an agent with actions and pass scoped `storage` on every call. Keep the same version and registered names when reopening a conversation. Running it with a hosted model may incur charges.

```ts
import { createAgent } from '@agent-inside/core'
import { updateBooking } from './booking'

const agent = createAgent({ model, tools: { updateBooking }, version: 'booking-v1' })
const chatResult = await agent.run('Change my booking to four.', { context, storage })
```

Show the offer only to the person deciding. To answer price questions as well, register a separate read that uses the same pricing rules as the action.

### Confirm or decline

Submit the decision for `chatResult` to the same agent. Your UI supplies `confirmBookingChange`. It saves the thread ID and displayed `actionId` for [recovery](../guides/recovery.md), shows the target, changes, warnings and expiry, and waits for an explicit yes or no. Return `true` to approve or `false` to reject. Any other value, including `undefined` when the guest closes the dialog, leaves the offer pending.

This example runs in one authenticated session. Across requests, rebuild the guest’s context and scoped storage for each decision.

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

[Try a price change in Playground](https://docs.rdlabo.dev/projects/agent-inside/playground/?demo=restaurant&scenario=reapproval). Approving the $200 offer triggers a simulated price change to $220. The booking stays at two guests until the guest accepts the new total.

## Request approval over MCP

[Collect the decision in the authenticated host](mcp.md#approve-a-change-in-the-host). Reuse the tools, storage and contract version. Save the thread and action IDs before asking the guest so the app can restore a changed offer or a lost reply.

## Handle the outcome

<a id="keep-the-operation-notice-separate-from-chat"></a>

### Show a confirmed change

When the status is `executed`, show a confirmation separately from the chat transcript and reload the booking from your service. If refreshing fails, retry only the read. For `rejected` or `not_executed`, leave the booking unchanged. A new `pending` result needs a fresh decision.

### If the reply is lost

[Check the original operation](../guides/recovery.md#restore-the-operation) before asking the guest to try again. If the saved result is `pending`, show that offer and collect a fresh decision. For `outcome_unknown`, verify the service’s receipt before retrying.

[Preview fields, timeouts and decision options](../reference/typescript-approval.md)
