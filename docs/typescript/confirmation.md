# Pause and resume an action

A guest wants to change a reservation from two to three. Show the new total
before saving. If the price changes during approval, ask again. The booking
service must check the caller’s permissions and the version in the same transaction.

Use a [form proposal](screen.md) if the guest only wants to edit the form.
For a framework-neutral browser state controller built on `@agent-inside/core/client`,
see [Headless approval UI recipe](headless-ui.md).

If the model proposes a change but only a lookup runs, the agent reports
that no action was taken and asks for clarification. This also applies
when the model misread a question as a request to change the booking.
Use the booking service’s receipt to show a confirmed change.

## Define the action

Reuse [`bookingTools`](tools.md#ask-what-would-change) with the guest’s
selected booking in `context.booking`. The `updateBooking` preview shows the party size
and total changing from two at ¥11,500 to three at ¥15,500. Its `execute`
passes the approved revision and idempotency key to `booking.change`.

For a web app, [accept messages and decisions on one route](http.md#share-one-agent).
The loop below shows the same decisions inside a single process using an AI SDK model.

## Register once, decide per request

```ts
import { createAgent } from '@agent-inside/core/ai-sdk';

const agent = createAgent({ model, tools: bookingTools })
  .threads({ conversations }, { version: 'booking-v1', ttlMs: 300_000 });
const thread = agent.thread({ scope });
let turn = await thread.run('Change my booking to three', { context });
while (turn.finishReason === 'interrupted') {
  const { interruptId, ...preview } = turn.interrupt;
  const approved = await showConfirmation(preview);
  turn = await thread.resume({ interruptId, approved }, { context });
}
console.log(turn.finishReason, turn.text);
```

Derive [scope and context](http.md#per-user-tool-permissions) from the current
server session. [Send both inputs to the same endpoint](headless-ui.md#connect-one-endpoint)
with `agent.handle`. For a custom approval route, reopen the saved thread with
`agent.thread({ id: threadId, scope })` and pass fresh context to `resume`.
Forward only `{ interruptId, approved }` from the explicit decision UI. The runtime
rejects extra fields. Never treat a free-text reply as approval.

Use `satisfies Tools<Context>` to preserve each tool’s kind. When checkpoints
are enabled and the tools might contain only reads, check for `thread.resume`
before calling it. A read-only map supports recovery alone.

The default TTL is five minutes. Change `execution.version` when the
tool implementation or schema changes incompatibly. Arguments must round-trip
through JSON. The runtime revalidates the original input and checks the
parsed result against the saved arguments. A successful `resume` returns
a text RunResult with zero model usage. The first approval uses `reply(result)`
if configured. Repeated approvals return `Action completed.`

## Check the outcome

A resolved `execute` marks the operation complete. Adapt service failures
such as `{ ok: false }` at this boundary. A thrown error after a claim can
leave the outcome unknown. [Reconcile it](#reconcile-an-uncertain-write)
before trying the operation again.

With `preview` alone, an action requires approval. Set `previewInChat: true`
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

Use `enabled` with the caller's current context to control access. A guest may
still need to see a quote even when a purchase exceeds their allowance.
Keep the quote side-effect free. If the app reviews a change before showing
it, apply that check to each new or renewed preview. When `approval` returns
`'not_required'`, there is no confirmation step to run that check.

Check the current allowance, access and expected revision in the same
transaction as the write. A spending limit can fall while the guest is
deciding, even when the price stays the same.

## Storage and failure recovery

Use a persistent `ThreadStore` with `withLock`. Store the complete
snapshot string, including the private interrupt record, under its opaque key.
Protect this record like the original data. Hold a cross-worker exclusive
lock through load, claim, business execution, and receipt save. Each save
must be durable when its promise resolves. A transaction that can roll back
the claim after a write or automatically replay its callback is unsuitable.

| State | Behavior |
| --- | --- |
| Pending | The run has settled and released its lock. A new message conflicts until decision or expiry. |
| Expired, invalidated or declined | The original command can no longer execute. A new request needs a fresh review. |
| Claimed | The durable claim precedes the write. Never retry an uncertain result. |
| Completed | Duplicate approval returns `Action completed.` while the receipt remains current. A subsequent turn replaces the receipt. |

When the next question arrives on the same authorized thread, Workers and
AI SDK pass the last completed or declined approval status to generation
and review. This signal contains no approval ID, arguments or result.
A request to stop cannot undo a completed operation. Show the recorded
outcome and request fresh approval for any reversal.

After worker loss or a failed receipt save, a claimed thread rejects new
work. Reconcile the interrupt ID against the business API under the same
store lock before marking the record completed or invalidated.

The server observer receives `interrupt.created` after the pending record
is saved and `interrupt.resolved` after its first durable decision. Approved
marks a stored claim. Other outcomes
are declined, expired or invalidated. Expiry is observed on access. Events
are best-effort telemetry without approval IDs and never replace receipts.

### Cancel a pending operation

Disconnecting, closing a stream or aborting an HTTP request does not revoke a
saved approval request. To cancel it, submit `approved: false` for its exact
interrupt ID. The first durable decision wins across devices. Cancellation
cannot undo a dispatched write. Only the original principal under the same
authorization scope can decide. Do not impersonate a requester to delegate
approval. MCP and `bindTools()` independently enforce access checks and confirmation
and have no access to the saved decision.

### Reconcile an uncertain write

An Action can supply `reconcile: async ({ idempotencyKey, context, abortSignal }) =>
context.booking.lookupOutcome(idempotencyKey, abortSignal)`. Query the
authoritative business ledger using the same key you forwarded in `execute`.
Return `completed`, `not_executed` (definitively no effect, including in-flight
work), or `unknown`. Absence from an eventually consistent index is unknown.

For a claimed operation, submit the original approval again or use
`thread.recover(runId)` with checkpoints. Under the thread lock, the runtime
rechecks authorization and the execution version.

Even after expiry, reconciliation only queries the operation status.
It never invokes the model or retries the write.
Confirmed outcomes replace the claim with a deterministic receipt. A fresh
request is required after non-execution. Unknown outcomes, exceptions and
missing handlers leave the claim blocked. The lookup itself must be safe to repeat.

## Action replies

After `execute` succeeds, the runtime returns `Action completed.` or the
string from `reply(result)`. Select only public fields. No model call follows
the action. Without a versioned thread, an action requiring approval returns
`Confirmation required. No action taken.`

For example, reserve bottles using an AI SDK model, a `stock` read and
the signed-in user’s inventory service. Import `createAgent` from
`@agent-inside/core/ai-sdk`, `tool` and `ToolKind` from `@agent-inside/core`
and `z` from `zod`. Enable [approval](#register-once-decide-per-request)
before running the action.

```js
const reserve = tool({
  kind: ToolKind.Action,
  description: 'Reserve bottles',
  inputSchema: z.strictObject({ sku: z.string(), quantity: z.number().int().positive() }),
  outputSchema: z.object({ quantity: z.int().nonnegative() }),
  async preview({ sku, quantity }) {
    const stock = await inventory.find(user, sku);
    if (!stock || quantity > stock.available) throw new Error('Insufficient stock');
    return {
      revision: stock.version,
      summary: `Reserve ${quantity} bottles of ${sku}?`,
      changes: { available: { before: stock.available, after: stock.available - quantity } },
    };
  },
  execute(args, { idempotencyKey, expectedVersion }) {
    if (!idempotencyKey || !expectedVersion) throw new Error('Missing approval data');
    return inventory.reserveOnce(user, args, { idempotencyKey, expectedVersion });
  },
  toModelOutput: result => ({ quantity: result.quantity }),
  reply: result => `Reserved. ${result.quantity} bottles remain.`,
});
const agent = createAgent({ model, tools: { stock, reserve } });
```
