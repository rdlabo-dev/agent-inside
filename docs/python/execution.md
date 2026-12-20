# Recover a task at a tool boundary

If a connection drops during a booking change, recover the original run before
offering another attempt. Use a [locking store](store-recipes.md) with a
version. Plain `agent.threads(store)` saves completed turns only.

## Save both IDs before starting

For the [booking action](tools.md#preview-a-change), generate a unique
operation ID on the server. The SDK passes it to the journal and supplies
it as `idempotency_key` to the action. Save it with the thread ID
under the authenticated owner before dispatch.

```python
from uuid import uuid4

owner = [tenant_id, user_id, ctx.venue_id, ctx.booking_id, ctx.membership_revision]
run_id = str(uuid4())
saved = Agent(model, tools=booking_tools).threads(conversations, version="booking-v1")
thread = saved.thread()
await remember(owner, thread.id, run_id)
turn = await thread.run("Change my booking to three", run_id=run_id, context=ctx)
```

## After a disconnect

Rebuild [the original session](http.md#share-one-agent) from current access.
Load both IDs only after checking current access. If the venue, booking or membership
changed, keep the old chat private. Resolve any uncertain write through the
booking service before offering another change. Reopen the store with the same version.
Build fresh `ctx` with current permissions. The SDK restores the operation ID.
Pass the current [allowance](usage.md).

```python
thread = saved.thread(id=thread_id)
turn = await thread.recover(run_id, context=ctx, limits={"token_budget": remaining})
```

For an interrupted read, recovery restarts inference from the saved question and completed history. Matching
reads reuse saved results after access checks. Store these results privately.
A correction clears them. The thread saves a correction before acknowledging it
to the queue.

## Continue after confirmation

A pending approval returns the saved preview. Show it again and
[resume the same operation](confirmation.md#resume-the-operation) with the
guest’s decision. Reconciliation checks the receipt without repeating the write.
To verify this locally, [run the booking demo](examples.md#inspect-a-booking-change)
and check that replaying approval leaves one saved change.

For a separate ledger, [bind `journal(run_id)`](store-recipes.md#bind-the-operation-journal) on the locked row. A claim resumes through reconciliation. Never create
a new operation to bypass an uncertain outcome. Use [discard](confirmation.md#cancel-before-dispatch)
to stop a pending request. Checkpointed turns reject `output`. Use an unversioned thread for typed turns.
