# Recover a task at a tool boundary

The connection drops after the service accepts a reservation. Before trying
again, check whether the write took effect. A checkpoint records where to
resume. Your service must still recognize a repeated write.

## Save both IDs before starting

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

For relative dates, keep the original business date and week boundary with
the run ID. Pass them back in `instructions` when calling `recover`. Using
the new day's date can change what “tomorrow” means. If you cannot restore
the original reference, discard the read-only checkpoint and ask for an
explicit date before starting a new run.

Every server-side run includes `turn.threadId` and `turn.runId`, including
failed and cancelled runs. An explicit one-off run has a null thread ID. Keep the starting event if the process may exit
before returning a turn. A recovery keeps the original execution ID on the
turn. Events and trace entries identify each new inference segment separately.
The public HTTP response excludes the execution ID.

Cancellation stops work but preserves saved evidence. After cancellation or
disconnect, pass the same trusted context to `await thread.discard(turn.runId, { context })` to abandon a read checkpoint or a pending approval.
Recovering a pending approval returns the saved preview without executing the action. Supply fresh context. Discard returns
true only when the matching checkpoint was removed.
It preserves conversation history and recorded usage. A stale ID, different
owner, claim or write receipt prevents removal. Store failures reject.

### What a checkpoint can restore

- Only portable reads and actions support checkpoints. Use text turns.
- Each successful read records JSON arguments and results. Keep these
  records private. Recovery uses the last saved result per read and validated
  argument set. Nested object key order is ignored. Array order matters.
  A snapshot reflects the prior run and may be out of date. Recheck current state in the business API before writing.
- An immediate write records a claim before dispatch. Enforce the provided
  idempotency key in your API. Recovery of a completed write returns
  `Action completed.` without inference. An uncertain claim blocks recovery and new messages until
  the host reconciles it under the lock.
  For a direct call through `bindTools`, use the business key returned by
  `consumeApproval` to reconcile the operation. Resolve outstanding claims
  from older versions before switching runtimes.
- The first checkpoint is written at a tool boundary. Recovery cannot restart
  arbitrary JavaScript, replay a model stream or recover before that point.
  An expired or incompatible checkpoint cannot be resumed. Change the version
  when changing tools or their visibility, and rotate access versions as usual.
- Use the [confirmation storage contract](confirmation.md#storage-and-failure-recovery).
  Manual scopes must include identity and current membership versions.
  External MCP clients own their execution loop and cannot resume a chat.

## Continue after confirmation

Versioned threads with portable actions support `resume` automatically.
Opt into saving intermediate results with `checkpoints: true` for `recover`
and `discard`. Read-only threads need this flag for durable execution.
Approval rechecks the command and the preview. A change requires another
decision. A successful write returns the [action reply](confirmation.md#action-replies). Approval,
decline and receipt replay use no model calls.

See [rolling upgrades](store-recipes.md#rolling-upgrades) before changing
the runtime while operations are pending.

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
