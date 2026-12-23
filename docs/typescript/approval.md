# Implementing approval · TypeScript

Use a thread when you want the SDK to pause for approval and recheck the offer. Chat, MCP and a form using `agent.run(proposal)` all support this flow.

Calling the action directly executes it immediately. Your app must collect any required approval and handle recovery.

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
  previewInChat({ guests }, { context }: ToolContext<Booking>) {
    return context.quote(guests)
  },
  execute({ guests }, { context, revision, actionId }) {
    revision ??= context.approval?.revision
    actionId ??= context.approval?.actionId
    if (!revision || !actionId) throw new Error('Missing approval')
    return context.change(guests, revision, actionId)
  },
})

const bookingTools = { update }
```

The tool ID `booking.update` stays fixed. Each thread offer gets its own `actionId` and carries the approved `revision`. For a direct save, load both values from your app’s approval record for this guest, booking and input.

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

## Request approval from a form

Use the authenticated booking context and the edited values on **Review**. No model is required.

```ts
import { createAgent } from '@agent-inside/core'

// On Review, with the edited form values
const actions = createAgent({ tools: bookingTools, storage, version: 'booking-v1' })
let offer = await actions.run({ name: 'update', args: form.values() }, { context })
if (!offer.threadId) throw new Error('Missing thread')
let thread = actions.thread({ id: offer.threadId })
```

On a single HTTP route, have the app call `run` for review and `resume` for a decision. The built-in chat handler does not accept a new form proposal. Save the thread ID in the authorized session. If there is no interrupt, check the result before continuing.

### Set the approval window

Offers expire after **15 minutes** by default. For a five-minute window, pass `approvalTimeoutMs: 300_000`
alongside `context` in `agent.run`, `thread.run` or the host's `handle` options. Use a positive whole number of milliseconds.
The clock starts when the offer is issued. Restoring it keeps its deadline. If the terms change, the new offer gets
the same duration and requires a new decision. The next run uses the default unless you set it again.

### Edit an offer

To discard an offer and review edits, decline the displayed action ID first. A chat message alone leaves the offer pending. Use fresh context for each operation. The SDK captures the edited arguments when processing starts.

```ts
if (offer.interrupt) {
  const discarded = await thread.resume({ actionId: offer.actionId, approved: false }, { context })
  if (discarded.actionStatus !== 'declined') throw new Error('Restore the original thread')
  offer = await actions.run({ name: 'update', args: form.values() }, { context })
  if (!offer.threadId) throw new Error('Missing thread')
  thread = actions.thread({ id: offer.threadId })
}
```

If the decline fails or its outcome is unclear, stop and restore the original thread. After a new proposal, replace the saved thread ID in the authorized session and [ask for a new decision](#confirm-or-decline).

<a id="from-a-question-to-a-confirmed-change"></a>

## Request approval from chat

The model can request an estimate through `previewInChat`. Use `preview` when only the person confirming the change should see the offer.

Use your configured model and the authorized booking context. Display the quote and wait for the next message. The reservation stays at two.

```ts
import { createAgent } from '@agent-inside/core'

const agent = createAgent({ model, tools: bookingTools, storage, version: 'booking-v1' })
const thread = agent.thread()
const quote = await thread.run('What would four guests cost?', { context })
```

When the guest asks for a change, pass their message to the same thread.

```ts
const offer = await thread.run('Change my booking to four.', { context })
```

## Request approval over MCP

[Collect the decision in the authenticated host](mcp.md#approve-a-change-in-the-host). Reuse the tools, storage and contract version. Save the thread and action IDs before asking the guest so the app can restore a changed offer or a lost reply.

## Confirm or decline

For either form or chat, `confirmInApp` is your UI. Show the target, changes, warnings and expiry. Wait for an explicit yes or no on each offer. Rebuild authenticated context for each request. Keep the displayed `actionId` with the thread ID for [recovery](../guides/recovery.md).

```ts
let result = offer
while (result.interrupt) {
  const approved = await confirmInApp(result.interrupt)
  result = await thread.resume({ actionId: result.actionId, approved }, { context })
}
```

If the price changes, the next preview has a new action ID. Never reuse the previous decision. Only `result.actionStatus === 'completed'` confirms a saved change.

## Recover an uncertain write

After a disconnect, verify the guest and booking again and use fresh context. Use the agent that created the offer (`actions` for a form or `agent` for chat). Restore the saved thread before considering a retry.

```ts
const reopened = actions.thread({ id: savedThreadId })
const pending = await reopened.restore({ context })
```

If a preview is still pending, use the same decision loop with `reopened` and the restored result. For `outcome_unknown`, [check the original receipt](../guides/recovery.md#verify-the-receipt) before offering another change.

## Keep the operation notice separate from chat

Use `finishReason` for the turn and `actionStatus` for the write. If refreshing the record fails, retry only the read.

```ts
if (result.actionStatus === 'completed') {
  showNotice('Reservation updated.')
  const current = await context.current()
  renderBooking(current)
}
```

## Draft a change in an existing form

The user can edit a suggested value before asking for a preview. A model with no tools fills the form. A separate agent with no model proposes the edited action.

Reuse the input schema only if validation preserves the editable values. Otherwise use a plain form schema and apply the transformation once, at proposal time.

```ts
import { createAgent } from '@agent-inside/core'

const draft = await createAgent({ model }).run('Add two guests', {
  ephemeral: { guests: 2 }, output: bookingTools.update.inputSchema,
})
if (draft.output) form.fill(draft.output)
```

## Further reading

[Storage and commit guarantees](../guides/approval.md#what-the-host-guarantees) · [Recovery](../guides/recovery.md)

[Pricing](../../test/booking.ts) · [SQLite storage](../../test/worker.mjs) · [Form approval](../../test/direct.mjs) · [App flows](../../test/app-journeys.mjs)
