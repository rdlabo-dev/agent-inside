# Implementing approval · TypeScript

A guest asks to change a booking from two people to four. Your app shows the new total before changing the booking. If the price changes while the guest is deciding, the SDK returns a new offer and waits for another decision.

## How approval works

1. Your [action](tools.md#what-is-an-action) calculates the proposed change without writing. The SDK stores the offer and returns `pending` to the host.
2. Your app shows the terms and sends the guest’s explicit decision with the displayed action ID. Closing the dialog leaves the offer pending.
3. On approval the SDK checks the offer again. If the terms still match, your service checks the revision and applies the change once. Only `executed` confirms a write.

Actions request approval by default. Pass scoped `storage` to the function or agent. Only set `preview: false` in trusted host code when the app authorizes immediate execution.

[Run the complete booking example](../../examples/typescript/booking.mts) with `node booking.mts` after the [Quick Start setup](README.md). Type `Approve` or `Reject` to see the write count. The example holds one guest’s booking in memory for a single sequential session.

## Define an action

### Show the guest what will change

In `booking.ts`, wrap your app’s `Booking` service with the SDK’s `tool` function. This booking accepts one to four guests. Your app supplies the authenticated service as `context`. `context.quote(4)` calculates the change without saving it. Keep `revision` private. Show the guest the summary, changes and any warnings. Here `total` is in dollars. See [all preview fields](#preview-fields).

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

Use your booking service for both the quote and the write. The [complete example](../../examples/typescript/booking.mts) shows the same flow with in-memory data.

```ts
import { tool, type ToolContext } from '@agent-inside/core'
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

In this example you define `updateBooking`. The SDK adds `updateBooking.restore()` to read a saved offer or receipt. The tool ID `booking.update` stays fixed. Keep existing registration names when reopening saved threads. Each thread offer gets its own `actionId` and carries the approved `revision`.

This handler requires an approved revision. A handler that supports immediate execution must handle the absence of both fields.

At commit, `context.change` must check access, party size and the approved revision and save at most once per action ID, all atomically.

<a id="thread-storage"></a>

### Keep the offer until the guest decides

For local examples and tests, create a store once per authorized guest and booking.

```ts
import { memoryStorage } from '@agent-inside/core'

const storage = memoryStorage()
```

Reuse the same store for the decision and recovery. For production, [choose a durable store and scope it to the caller](storage.md#access-control).

### Set the approval window

Offers expire after 15 minutes by default. For a five-minute window, pass `approvalTimeoutMs: 5 * 60 * 1000`
alongside `context` in `updateBooking`, `agent.run` or the host's `handle` options. Use a positive whole number of milliseconds.
Set the window on the proposal. A decision cannot change it.
The clock starts when the offer is issued. Restoring it keeps its deadline. If the terms change, the new offer gets
the same duration and requires a new decision. The next run uses the default unless you set it again.

## Request approval in your app

Choose the path your guest is using. A form can call the function directly. Chat and MCP use the same definition with their own ways of collecting the decision.

### Call an action as a function

Pass the decision back to the same function with fresh authenticated context and storage scoped to the same guest.

```ts
import { updateBooking } from './booking'

let result = await updateBooking({ guests: 4 }, { context, storage })
```

The next step belongs to your app. The local `booking-ui` module displays the offer and waits for the guest. Return `true` for Approve, `false` for Reject, or `undefined` if the guest closes the dialog. Keep the [thread and action IDs](../guides/recovery.md) in the authorized session. This example stays in one session. Across requests, rebuild `context` and `storage` for each decision.

```ts
import { confirmBookingChange } from './booking-ui'

while (result.status === 'pending') {
  const approved = await confirmBookingChange(result)
  if (typeof approved !== 'boolean') break
  result = await updateBooking({
    actionId: result.actionId,
    action: approved ? 'approve' : 'reject',
    context, storage,
  })
}
```

If the price changes, show the new terms and collect a new decision. The function uses its tool ID as the default contract version. If you set `version`, pass the same value on review, decision and `updateBooking.restore`.

### Request approval from a form

Use the [booking action](#define-an-action) with the guest count from your own form (`guests`). On Review, pass only the edited business fields. Build decision options in the authenticated host after an explicit choice. Never forward a request body or model output as options. The action ID identifies an offer and grants no authority.

```ts
let offer = await updateBooking({ guests }, { context, storage })
if (!offer.threadId) throw new Error('Missing thread')
```

Save the thread ID and displayed action ID in the authorized session. Use the [function above](#call-an-action-as-a-function) for decisions. The built-in chat handler accepts chat requests. A form can use its own route without a model.

#### Edit an offer

When the guest edits the count, read `editedGuests` from your form. Decline the displayed action ID before proposing the new count. A chat message alone leaves the offer pending. Use fresh context for each operation. The SDK captures the edited arguments when processing starts.

```ts
if (offer.status === 'pending') {
  const discarded = await updateBooking({ actionId: offer.actionId, action: 'reject', context, storage })
  if (discarded.status !== 'rejected') throw new Error('Restore the original thread')
  offer = await updateBooking({ guests: editedGuests }, { context, storage })
  if (!offer.threadId) throw new Error('Missing thread')
}
```

If the decline fails or its outcome is unclear, stop and restore the original thread. After a new proposal, replace the saved thread ID in the authorized session and show the new offer. [Send the new decision to the same function](#call-an-action-as-a-function).

#### Draft a change in an existing form

Here `form` is your app’s booking form. The user can edit a suggested value before asking for a preview. A model with no tools fills the form. The form calls the function directly with the edited values.

Reuse the input schema only if validation preserves the editable values. Otherwise use a plain form schema and apply the transformation once, at proposal time.

```ts
import { createAgent } from '@agent-inside/core'
import { updateBooking } from './booking'

const draft = await createAgent({ model }).run('Add two guests', {
  ephemeral: { guests: 2 }, output: updateBooking.inputSchema,
})
if (draft.status === 'completed') form.fill(draft.output)
```

<a id="from-a-question-to-a-confirmed-change"></a>

### Request approval from chat

Use your configured model and the authorized booking context. The example registers only the change action. Running it with a hosted model may incur charges.

```ts
import { createAgent } from '@agent-inside/core'
import { updateBooking } from './booking'

const agent = createAgent({ model, tools: { updateBooking }, version: 'booking-v1' })
const chatResult = await agent.run('Change my booking to four.', { context, storage })
```

For “What would four cost?”, register a [price lookup](../../test/booking.ts) alongside the action. The model can request the price without creating an offer. Show the approval preview only to the person deciding.

#### Confirm or decline

Continue with `chatResult` from Quick Start or the example above. Submit the decision to the same agent. Your UI supplies `confirmBookingChange`. It saves the thread ID and displayed `actionId` for [recovery](../guides/recovery.md), shows the target, changes, warnings and expiry, and waits for an explicit yes or no. Return `true` to approve or `false` to reject. Any other value, including `undefined` when the guest closes the dialog, leaves the offer pending.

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

### Request approval over MCP

[Collect the decision in the authenticated host](mcp.md#approve-a-change-in-the-host). Reuse the tools, storage and contract version. Save the thread and action IDs before asking the guest so the app can restore a changed offer or a lost reply.

## Handle the outcome

<a id="keep-the-operation-notice-separate-from-chat"></a>

### Show a confirmed change

When the status is `executed`, show a confirmation separately from the chat transcript and reload the booking from your service. If refreshing fails, retry only the read. For `rejected` or `not_executed`, leave the booking unchanged. A new `pending` result needs a fresh decision.

### Recover an uncertain write

After a disconnect, verify the guest and booking again and use fresh context. Use `updateBooking.restore` for a form or `agent.restore` for chat. Restore the saved thread before considering a retry.

```ts
const pending = await agent.restore(savedThreadId, { context, storage })
```

If a preview is still pending, use the same decision loop with the restored result. For `outcome_unknown`, [check the original receipt](../guides/recovery.md#verify-the-receipt) before offering another change.

## Approval reference

### Preview fields

Return these fields from the preview. The serialized offer must fit in 16 KiB.

| Property | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `revision` | string | Yes | — | Nonblank private version covering every material term. Check it again at commit. |
| `summary` | string | Yes | — | Nonblank description of the proposed change. |
| `changes` | Object | Yes | — | Nonempty public fields showing the effects. |
| `warnings` | List of strings | No | None | Show each warning before asking for a decision. |

### Decision and recovery options

Use the [direct call options](tools.md#direct-call-options) for functions and forms. For chat, see [decision arguments](agent.md#decisions) and [result fields](agent.md#result). For MCP, see [host approval](mcp.md#approve-a-change-in-the-host).

For [diagnostics](../guides/context.md#observing-calls), pass `logger` on each direct action call, including approval, rejection and `restore`. The SDK does not store it with the offer.

## Further reading

[Storage and commit guarantees](../guides/approval.md#what-the-host-guarantees) · [Recovery](../guides/recovery.md)

[Pricing](../../test/booking.ts) · [SQLite storage](../../examples/storage/sqlite.ts) · [Form approval](../../test/direct.mjs) · [App flows](../../test/app-journeys.mjs)
