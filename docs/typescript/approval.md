# Implementing approval · TypeScript

Use a thread when you want the SDK to pause for approval and recheck the offer. A form can call the same action you register for chat and MCP.

Actions request approval by default. Pass scoped `storage` to the function or agent. Only set `preview: false` in trusted host code when the app authorizes immediate execution.

For [diagnostics](../guides/context.md#observing-calls), pass `logger` on each direct action call, including approval, rejection and `restore`. The SDK does not store it with the offer.

## Define an action

This booking accepts one to four guests. Here `context` is your authenticated booking service (`Booking`). `quote(4)` calculates the change without saving it. Keep `revision` private and show the guest the summary and changes.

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

```ts
import { tool, type ToolContext } from '@agent-inside/core'
import { z } from 'zod'

const update = tool({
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

const bookingTools = { update }
```

The tool ID `booking.update` stays fixed. Each thread offer gets its own `actionId` and carries the approved `revision`.

This handler requires an approved revision. A handler that supports immediate execution must handle the absence of both fields.

At commit, `change` must check access, party size and the approved revision and save at most once per action ID, all atomically.

## Thread storage

Use durable storage for approval. Here `db` is your app's database adapter, already scoped to the authenticated owner and booking. These example methods store snapshots as JSON text.

```ts
import type { ThreadStorage } from '@agent-inside/core'

const storage: ThreadStorage = {
  withLock: (id, work) => db.withThreadLock(id, work),
  load: async id => (await db.readSnapshot(id)) ?? undefined,
  save: async (id, data) => { await db.commitSnapshot(id, data) },
}
```

The SDK passes an opaque string to `save`. Return `undefined` from `load` for a new thread. Hold an exclusive lock per thread across all workers. Each save must commit before returning, including the claim saved before the action runs. A single transaction around the whole lock would delay that commit.

Set `version` to identify the stored contract. Change it when saved operations take on a different meaning.

## Call an action as a function

Pass the decision back to the same function with fresh authenticated context and storage scoped to the same guest.

```ts
let result = await update({ guests: 4 }, { context, storage })
while (result.status === 'pending') {
  const approved = await confirmInApp(result)
  result = approved
    ? await update({ approve: result.actionId, context, storage })
    : await update({ reject: result.actionId, context, storage })
}
```

If the price changes, show the new terms and collect a new decision. The function uses its tool ID as the default contract version. If you set `version`, pass the same value on review, decision and `update.restore`.

## Request approval from a form

On **Review**, pass only the edited business fields. Build decision options in the authenticated host after an explicit choice. Never forward a request body or model output as options. The action ID identifies an offer and grants no authority.

```ts
let offer = await update({ guests: form.values().guests }, { context, storage })
if (!offer.threadId) throw new Error('Missing thread')
```

Save the thread ID and displayed action ID in the authorized session. Use the [function above](#call-an-action-as-a-function) for decisions. The built-in chat handler accepts chat requests. A form can use its own route without a model.

### Set the approval window

Offers expire after **15 minutes** by default. For a five-minute window, pass `approvalTimeoutMs: 5 * 60 * 1000`
alongside `context` in `update`, `agent.run` or the host's `handle` options. Use a positive whole number of milliseconds.
Set the window on the proposal. A decision cannot change it.
The clock starts when the offer is issued. Restoring it keeps its deadline. If the terms change, the new offer gets
the same duration and requires a new decision. The next run uses the default unless you set it again.

### Edit an offer

To discard an offer and review edits, decline the displayed action ID first. A chat message alone leaves the offer pending. Use fresh context for each operation. The SDK captures the edited arguments when processing starts.

```ts
if (offer.status === 'pending') {
  const discarded = await update({ reject: offer.actionId, context, storage })
  if (discarded.status !== 'rejected') throw new Error('Restore the original thread')
  offer = await update({ guests: form.values().guests }, { context, storage })
  if (!offer.threadId) throw new Error('Missing thread')
}
```

If the decline fails or its outcome is unclear, stop and restore the original thread. After a new proposal, replace the saved thread ID in the authorized session and [ask for a new decision](#confirm-or-decline).

<a id="from-a-question-to-a-confirmed-change"></a>

## Request approval from chat

For “What would four cost?”, register a [price lookup](../../test/booking.ts) alongside the action. The model can request the price without creating an offer. Only the person deciding sees the approval preview.

Use your configured model and the authorized booking context.
```ts
import { createAgent } from '@agent-inside/core'

const agent = createAgent({ model, tools: bookingTools, version: 'booking-v1' })
const offer = await agent.run('Change my booking to four.', { context, storage })
```

## Request approval over MCP

[Collect the decision in the authenticated host](mcp.md#approve-a-change-in-the-host). Reuse the tools, storage and contract version. Save the thread and action IDs before asking the guest so the app can restore a changed offer or a lost reply.

## Confirm or decline

For a form, replace `agent.run` with `update` below. In chat, `confirmInApp` is your UI. Show the target, changes, warnings and expiry. Wait for an explicit yes or no on each offer. Rebuild authenticated context for each request. Keep the displayed `actionId` with the thread ID for [recovery](../guides/recovery.md).

```ts
let result = offer
while (result.status === 'pending') {
  const approved = await confirmInApp(result)
  result = await agent.run(approved ? { approve: result.actionId, context, storage } : { reject: result.actionId, context, storage })
}
```

If the price changes, the next preview has a new action ID. Never reuse the previous decision. Only `result.status === 'executed'` confirms a saved change.

## Recover an uncertain write

After a disconnect, verify the guest and booking again and use fresh context. Use `update.restore` for a form or `agent.restore` for chat. Restore the saved thread before considering a retry.

```ts
const pending = await agent.restore(savedThreadId, { context, storage })
```

If a preview is still pending, use the same decision loop with the restored result. For `outcome_unknown`, [check the original receipt](../guides/recovery.md#verify-the-receipt) before offering another change.

## Keep the operation notice separate from chat

Show success only for `executed`. If refreshing the record fails, retry only the read.

```ts
if (result.status === 'executed') {
  showNotice('Reservation updated.')
  const current = await context.current()
  renderBooking(current)
}
```

## Draft a change in an existing form

The user can edit a suggested value before asking for a preview. A model with no tools fills the form. The form calls the function directly with the edited values.

Reuse the input schema only if validation preserves the editable values. Otherwise use a plain form schema and apply the transformation once, at proposal time.

```ts
import { createAgent } from '@agent-inside/core'

const draft = await createAgent({ model }).run('Add two guests', {
  ephemeral: { guests: 2 }, output: bookingTools.update.inputSchema,
})
if (draft.status === 'completed') form.fill(draft.output)
```

## Further reading

[Storage and commit guarantees](../guides/approval.md#what-the-host-guarantees) · [Recovery](../guides/recovery.md)

[Pricing](../../test/booking.ts) · [SQLite storage](../../test/worker.mjs) · [Form approval](../../test/direct.mjs) · [App flows](../../test/app-journeys.mjs)
