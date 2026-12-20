# Recover a task at a tool boundary

The connection drops after the service accepts a reservation. Before trying
again, check whether the write took effect. A checkpoint records where to
resume. Your service must still recognize a repeated write.

## Capture both IDs when the run starts

For the [AI SDK model](README.md) and [booking tools](tools.md#ask-what-would-change), enable
checkpoints on a trusted thread with a persistent, [locking conversation store](store-recipes.md).

```ts
import { createAgent } from '@agent-inside/core/ai-sdk';

const agent = createAgent({ model, tools: bookingTools })
  .threads({ conversations }, { version: 'booking-v1', checkpoints: true });
const scope = [tenantId, userId, venueId, bookingId, membershipRevision] as const;
const thread = agent.thread({ scope });
const execution = thread.runStreamed('Change my booking to three', { context });
for await (const event of execution.events) {
  if (event.type === 'run.started') await remember(scope, thread.id, event.runId);
}
const turn = await execution.result;
```

## After a disconnect

Keep the IDs on the server. To restore the last saved checkpoint in another
worker, rebuild the [scope](http.md#per-user-tool-permissions) and context from
current access. Load the original IDs only under that scope. If the venue,
booking or membership changed, keep the old chat private. Resolve any uncertain write through the
booking service before offering another change.

Recovering a read starts a separately metered inference segment. Pass the
[current allowance](usage.md#per-user-allowances) on each segment.

```ts
const thread = agent.thread({ id: threadId, scope });
const turn = await thread.recover(runId, { context, limits: { tokenBudget: remaining } });
```

For relative dates restore the original business date and week boundary
in `instructions`. If unavailable, discard the read checkpoint and ask for
an explicit date. Keep the original server-side run ID. HTTP excludes it.

| Saved state | What to do |
| --- | --- |
| No tool boundary yet | There is no checkpoint to restore. Check the business service before retrying. |
| Completed read | Matching arguments reuse the saved result. Recheck mutable facts before writing. |
| Pending approval | Show the saved preview. Recovery leaves the booking unchanged. |
| Claimed write | [Reconcile the original key](confirmation.md#reconcile-an-uncertain-write) under lock. An uncertain outcome blocks new work. |
| Completed write | Recovery returns `Action completed.` without inference. |

Cancellation preserves the checkpoint. Use `await thread.discard(runId, { context })`
to abandon a read or pending approval. It returns true only after removal.
It preserves history and usage. A different owner, stale ID, claim or receipt
prevents removal. Storage failures reject.

## Continue after confirmation

Versioned portable actions support [`resume`](confirmation.md) automatically.
Enable `checkpoints: true` for `recover` and `discard` on portable reads and
actions with text output. External MCP clients own their execution loop.
Expired or incompatible checkpoints cannot resume. Version tool changes
and plan [rolling upgrades](store-recipes.md#rolling-upgrades).

## Durable attachments

To resume a run that includes attachments, enable checkpoints and provide
`storage.artifacts` alongside your locked conversation store. Its two methods are
`put(key, parts, expiresAt)` and `get(key)`. Store the ordered parts with their
`Uint8Array` bytes, enforce the absolute expiry in Unix milliseconds, and
automatically delete expired entries, including abandoned uploads. Use private
storage and treat the entire key as opaque and sensitive.

A run stores its input separately before inference. The checkpoint holds an ID,
SHA-256 digest and deadline. On recovery or approval the agent reauthorizes the
caller, loads the input under the same authorized thread key and checks the
digest and model capabilities. Missing or changed content stops the operation.
Declining a request and reconciling a claimed write do not need the original bytes.
After completion, a new question sees conversation text only.
