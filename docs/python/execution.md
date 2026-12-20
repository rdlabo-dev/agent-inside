# Recover a task at a tool boundary

If a connection drops during a booking change, recover the original run before
offering another attempt. Use a [locking store](store-recipes.md) with a
version. Plain `agent.threads(store)` saves completed turns only.

## Save both IDs before starting

Generate a unique `run_id` on the server. Save it with the thread ID under
the authenticated owner. For a write, use this ID for the business operation.

```python
saved = agent.threads(store, version="inventory-v1")
thread = saved.thread(scope=owner)
await remember(owner, thread.id, run_id)
turn = await thread.run(question, run_id=run_id, context=shop)
```

## After a disconnect

Load those IDs for the same owner. Reopen the store with the same version
and pass fresh services and the current [allowance](usage.md).

```python
thread = saved.thread(id=thread_id, scope=owner)
turn = await thread.recover(run_id, context=shop, limits={"token_budget": remaining})
```

Recovery restarts inference from the saved question and completed history. Matching
reads reuse saved results after access checks. Store these results privately.
A correction clears them. The thread saves a correction before acknowledging it
to the queue.

A pending approval returns the saved
preview. Reconciliation checks the receipt without repeating the write.

For actions, [bind `journal(run_id)`](store-recipes.md#bind-the-operation-journal) on the locked row. A claim resumes through reconciliation. Never create
a new operation to bypass an uncertain outcome. Use [discard](confirmation.md#cancel-before-dispatch)
to stop a pending request. Checkpointed turns reject `output`. Use an unversioned thread for typed turns.
