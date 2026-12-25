# Approval API reference (TypeScript)

## Preview fields

Return these fields from the preview. Keep the serialized proposal within 16 KiB.

| Field | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `revision` | string | Yes | — | Nonblank private version covering every material term. Check it again at commit. |
| `summary` | string | Yes | — | Nonblank description of the proposed change. |
| `changes` | Object | Yes | — | Nonempty public fields showing the effects. |
| `warnings` | List of strings | No | None | Show each warning before asking for a decision. |

The public pending result omits `revision`. See the [example preview result](../typescript/approval.md#preview-the-change).

### Verify the approved terms at commit

After approval, the SDK passes `actionId` and `revision` to the `execute` callback. Use the same contract version for the initial request, the decision and restore. Direct calls default to the tool ID.

| Condition | Status |
| --- | --- |
| Recalculating the preview at approval time reveals different terms | `pending` with a new `actionId` |
| The service detects a conflict just before commit and returns `{ status: 'version_conflict' }` without writing | `not_executed` |
| The service confirms the approved change | `executed` |
| The user declines | `rejected` |
| The outcome of the write cannot be verified | `outcome_unknown` |

## Decision and recovery properties

For functions and forms, use the [direct call options](typescript-tools.md#properties-for-direct-calls). For chat, see [decision arguments](typescript-agent.md#approve-or-reject-a-proposal) and [result fields](typescript-agent.md#result). For MCP, see [host approval](../examples/typescript-mcp.md#approve-changes-in-the-host).

For [diagnostics](logging.md), pass `logger` on each direct call, including approval, rejection and `restore`. The SDK does not store it with the proposal.

## Set the approval window

Set `approvalTimeoutMs` in the second argument when calling a tool such as `updateBooking` directly or using `agent.run()` or `agent.handle()`.

| Setting | Behavior |
| --- | --- |
| Type | Positive integer |
| Unit | Milliseconds |
| Default | `900000` (15 minutes) |
| When to set it | When creating the proposal. It cannot change at decision time. |
| Start | When the SDK issues the proposal |
| Restore | Preserves the original expiry |
| Reapproval | Starts a fresh window of the same length when the SDK issues a new proposal |
| New request | Uses the default unless you specify a duration again |

## Suggest form values with a model

To help fill a booking form, use the input schema of `updateBooking` as the reply type without registering any tools. For a booking of two, “Add two more guests” produces `{ guests: 4 }`. Fill the form with this value. The booking remains unchanged.

Use your chat model and storage for `model` and `storage`, and your app’s booking form for `form`. If validation transforms values, define a separate form schema and transform the input once when creating the proposal.

```ts
import { createAgent } from '@agent-inside/core'
import { updateBooking } from './booking'

const draft = await createAgent({ model }).run('Add two more guests', {
  storage, ephemeral: { guests: 2 }, output: updateBooking.inputSchema,
})
if (draft.status === 'completed') {
  form.fill(draft.output)
}
```

After the user reviews and edits the fields, [create a proposal from the form values](../typescript/approval.md#request-approval-in-a-form).

## Related resources

- [Storage and commit guarantees](../typescript/approval.md#save-changes-in-a-booking-service)
- [Recovery](../typescript/approval.md#recover-when-no-response-arrives-after-approval)
- [Price calculation](../../test/booking.ts)
- [SQLite storage](../../examples/storage/sqlite.ts)
- [Form approval](../../test/direct.mjs)
- [App journeys](../../test/app-journeys.mjs)
