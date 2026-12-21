# Pause and resume an action

[Run the booking demo and check its output](../README.md#run-the-booking-demo-offline).
In your app, show the guest the exact preview and collect a new decision
if the terms change. Use the [browser approval UI](headless-ui.md) for a web client.
[Check access and retries before launch](../README.md#before-accepting-real-changes).

## Define the action

Keep the [server model](http.md#connect-the-model). Replace the availability lookup
with [`bookingTools`](tools.md#ask-what-would-change). Bind the guest’s
selected booking to `context.booking`. The `update` handler
passes the approved revision and idempotency key to `booking.change`.

For a web app, [accept messages and decisions on one route](http.md#share-one-agent).
The loop below shows the same decisions inside a single process using an AI SDK model.

## Register once, decide per request

Use a [locking store](store-recipes.md#sqlite-in-one-nodejs-isolate) for `conversations`.
Authorize the thread in the signed-in guest’s session. Your `showConfirmation`
function displays the preview and returns the guest’s explicit yes or no.

```ts
import { createAgent } from '@agent-inside/core';

const agent = createAgent({
  model,
  tools: bookingTools,
  storage: conversations,
  version: 'booking-v1',
});
const thread = agent.thread();
let turn = await thread.run('Change my booking to three', { context });
while (turn.finishReason === 'interrupted') {
  const { interruptId, ...preview } = turn.interrupt;
  const approved = await showConfirmation(preview);
  turn = await thread.resume({ interruptId, approved }, { context });
}
if (turn.finishReason === 'completed') console.log(turn.actionStatus, turn.text);
else console.log(turn.finishReason, turn.text);
```

Derive [access and context](http.md#per-user-tool-permissions) from the current
server session. [Send both inputs to the same endpoint](headless-ui.md#connect-one-endpoint)
with `agent.handle`. For a custom approval route, open `agent.thread({ id })` with the authorized ID and pass fresh context to `thread.resume`.
Forward only `{ interruptId, approved }` from the explicit decision UI. The runtime
rejects extra fields. Never treat a free-text reply as approval.

A declined decision also finishes the turn. For this approval flow, show a
saved booking only when `turn.finishReason === 'completed'` and
`turn.actionStatus === 'completed'`. On `declined` or `not_executed`, keep
the original booking. If the outcome is unknown, [check the receipt](#reconcile-an-uncertain-write).

Versioned threads require at least one action.

The preview expires after five minutes by default. Change the agent’s `version` when the
tool implementation or schema changes incompatibly. Arguments must round-trip
through JSON. The runtime revalidates the original input and checks the
parsed result against the saved arguments. A successful `resume` returns
a text RunResult with zero model usage. The first approval uses `reply(result)`
if configured. Repeated approvals return `Action completed.`

## Restore the approval screen

Reopen the authorized thread with `agent.thread({ id: threadId })` and call `await thread.pending({ context })`. Show the returned
interrupt exactly as on the first response. No model, preview function or
write runs. A missing, expired or inaccessible offer returns `undefined`.
A claimed write returns a marker with `status` set to `outcome_unknown` and
`interruptId`. Hide the decision buttons. Retry the original approval to reconcile
the receipt. Never submit a new write while the outcome is unknown.

## Check the outcome

A resolved `execute` marks the operation complete. Adapt service failures
such as `{ ok: false }` at this boundary. A thrown error after a claim can
leave the outcome unknown. [Reconcile it](#reconcile-an-uncertain-write)
before trying the operation again.

With `preview` alone, an action requires approval. Set `previewInChat: quote`
to offer the [preview display](tools.md#ask-what-would-change) in chat.

For conditional approval, supply a function returning `'required'` or
`'not_required'` for the validated input and request context. Provide a
side-effect-free `preview` for required and dynamic policies. Only a constant
`'not_required'` may omit it. A failed or invalid preview stops execution.

Return plain JSON of at most 16 KiB with a nonempty `revision` and `summary`,
a `changes` object and optionally a `warnings` array of strings. Each change
has a `before` value, an `after` value or both. Include all material details
in the user-facing summary, including any fees and warnings.

The runtime recomputes the preview before a confirmed write. A change to
any field, including a warning or fee at the same revision, requires a new
decision. Object key order is ignored. A renewed interrupt has a new ID and
the original expiry. Show its updated summary and collect a fresh decision.
The business API must check permissions, availability and `expectedVersion` atomically
with the write and enforce the supplied idempotency key. Return
`{ status: 'version_conflict' }` only if the conditional write had no effect
and a new preview is needed.

A required action without a resumable confirmation flow stops with
`confirmation_required`. Standalone and MCP calls cannot consume agent
approvals. Use `'not_required'` only when immediate execution is safe or
another trusted layer enforces confirmation.

## Check current limits before saving

Use `enabled` for access. Keep quotes side-effect free. Check allowance,
access and revision in the same transaction as the write, even if the
price is unchanged. Apply preview policy again on every renewed preview.

## Storage and failure recovery

Use a [persistent store with `withLock`](store-recipes.md#shared-storage)
through load, claim, execution and receipt save. Each save must be durable
before returning. Never roll back a claim after dispatch or retry the callback.

| State | Behavior |
| --- | --- |
| Pending | The run has settled and released its lock. A new message conflicts until decision or expiry. |
| Expired, invalidated or declined | The original command can no longer execute. A new request needs a fresh review. |
| Claimed | The durable claim precedes the write. Never retry an uncertain result. |
| Completed | Duplicate approval returns `Action completed.` while the receipt remains current. A subsequent turn replaces the receipt. |

A follow-up can see the last approval status. A reversal requires fresh
approval. The server emits `interrupt.created` after saving the request and
`interrupt.resolved` after the first durable decision. These best-effort
events omit approval IDs. Use the business ledger to verify the outcome.

### Cancel a pending operation

Closing the stream leaves the request pending. Submit `approved: false`
for the exact interrupt under the original principal and booking. The first
durable decision wins across devices. A dispatched write cannot be cancelled.
MCP and `bindTools()` require independent approval.

### Reconcile an uncertain write

An Action can supply `reconcile: async ({ idempotencyKey, context, abortSignal }) =>
context.booking.lookupOutcome(idempotencyKey, abortSignal)`. Query the
authoritative business ledger using the same key you forwarded in `execute`.
Return `completed`, `not_executed` (definitively no effect, including in-flight
work), or `unknown`. Absence from an eventually consistent index is unknown.

For a verified completion, the default chat receipt is `Action completed.`
Return `{ status: 'completed', text: 'Reserved four seats.' }` to supply a public
message for the reconciled approval. Keep private ledger data out of this text.

For a claimed approval, submit the original decision again. Under the thread lock, the runtime
rechecks authorization and the execution version.

Even after expiry, reconciliation only queries the operation status.
It never invokes the model or retries the write.
Confirmed outcomes replace the claim with a deterministic receipt. A fresh
request is required after non-execution. Unknown outcomes, exceptions and
missing handlers leave the claim blocked. The lookup itself must be safe to repeat.

For an immediate action on a versioned thread, forward the generated
`idempotencyKey` and implement `reconcile` if the response can be lost.
If a claim survives a failure, the next message only checks the previous
outcome. It returns `thread_conflict` and leaves the new request unprocessed.
Display the outcome before asking for a fresh request. A completed claim
left by a failed history save needs no lookup.

## Action replies

After `execute` succeeds, the runtime returns `Action completed.` or the
string from `reply(result)`. Select only public fields. No model call follows
the action. Without a versioned thread, an action requiring approval returns
`Confirmation required. No action taken.`

The [booking action](tools.md#ask-what-would-change) uses the guest count
and total from the saved receipt. A replay returns the completion notice.
