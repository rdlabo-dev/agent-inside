# Approval API reference · TypeScript

## Preview fields

Return these fields from the preview. The serialized offer must fit in 16 KiB.

| Property | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `revision` | string | Yes | — | Nonblank private version covering every material term. Check it again at commit. |
| `summary` | string | Yes | — | Nonblank description of the proposed change. |
| `changes` | Object | Yes | — | Nonempty public fields showing the effects. |
| `warnings` | List of strings | No | None | Show each warning before asking for a decision. |

### Show the guest what will change

`context.quote(4)` calculates the change without saving it. Keep `revision` private. Show the guest the summary, changes and any warnings. Here `total` is in dollars. See [all preview fields](#preview-fields).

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

Keep the same contract version for the initial call, the decision and restore. Direct calls default to the tool ID.

## Decision and recovery options

Use the [direct call options](../reference/typescript-tools.md#direct-call-options) for functions and forms. For chat, see [decision arguments](../typescript/agent.md#decisions) and [result fields](../typescript/agent.md#result). For MCP, see [host approval](../typescript/mcp.md#approve-a-change-in-the-host).

For [diagnostics](../guides/context.md#observing-calls), pass `logger` on each direct action call, including approval, rejection and `restore`. The SDK does not store it with the offer.

## Set the approval window

Offers expire after 15 minutes by default. For a five-minute window, pass `approvalTimeoutMs: 5 * 60 * 1000`
alongside `context` in `updateBooking`, `agent.run` or the host's `handle` options. Use a positive whole number of milliseconds.
Set the window on the proposal. A decision cannot change it.
The clock starts when the offer is issued. Restoring it keeps its deadline. If the terms change, the new offer gets
the same duration and requires a new decision. The next run uses the default unless you set it again.

## Editing a form

Use the [form handler](../typescript/approval.md#request-approval-from-a-form) as the starting point.

### Edit an offer

When the guest edits the count, read `editedGuests` from your form. Decline the displayed action ID before proposing the new count. A chat message alone leaves the offer pending. Use fresh context for each operation. The SDK captures the edited arguments when processing starts.

```ts
if (offer.status === 'pending') {
  const discarded = await updateBooking({ actionId: offer.actionId, action: 'reject', context, storage })
  if (discarded.status !== 'rejected') throw new Error('Restore the original thread')
  offer = await updateBooking({ guests: editedGuests }, { context, storage })
  if (!offer.threadId) throw new Error('Missing thread')
}
```

If the decline fails or its outcome is unclear, stop and restore the original thread. After a new proposal, replace the saved thread ID in the authorized session and show the new offer. Use its ID for the next decision.

### Draft a change in an existing form

Here `form` is your app’s booking form. The user can edit a suggested value before asking for a preview. A model with no tools fills the form. The form calls the function directly with the edited values.

Reuse the input schema only if validation preserves the editable values. Otherwise use a plain form schema and apply the transformation once, at proposal time.

```ts
import { createAgent } from '@agent-inside/core'
import { updateBooking } from './booking'

const draft = await createAgent({ model }).run('Add two guests', {
  storage, ephemeral: { guests: 2 }, output: updateBooking.inputSchema,
})
if (draft.status === 'completed') form.fill(draft.output)
```

## Further reading

[Storage and commit guarantees](../guides/approval.md#what-the-host-guarantees) · [Recovery](../guides/recovery.md)

[Pricing](../../test/booking.ts) · [SQLite storage](../../examples/storage/sqlite.ts) · [Form approval](../../test/direct.mjs) · [App flows](../../test/app-journeys.mjs)
