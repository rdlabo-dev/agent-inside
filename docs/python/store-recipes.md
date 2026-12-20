# Implement a conversation store

## Test a restart

[Run the SQLite example](../../examples/python/thread.py) with
`python -I examples/python/thread.py`. It reopens the database after a lost
connection and answers a follow-up using the completed turn. Expect
`Four seats.` followed by `Yes, four.`

## Shared storage

For completed turns, including typed answers, use `agent.threads(store)`. For [recovery](execution.md), bind a version before the first turn. The host supplies
an async context manager `store(scope, thread_id)` holding an exclusive lock
across the turn. It yields an object with async `load()` and `save(snapshot)`.
Load returns the saved dictionary or `None` for a new conversation. Each save
must commit independently, including when the rest of the turn is interrupted.
Use a trusted owner scope and an operation journal separate from this store.

The store receives a tuple for a sequence scope. Preserve its segment boundaries
when building storage keys. The SQLite example uses a single string owner.

Test two workers with the same owner and thread. Pause the first after
loading, then start the second. It must wait until the first releases the
lock and see the committed snapshot. Repeat with a failure after a save.
The save should survive and the second worker should still acquire the lock.

## Bind the operation journal

For versioned actions, the locked row must expose `journal(run_id)`. Return the durable
journal for this owner, thread and operation. Reopening the same key must
find the same record. Use the application's existing transaction and receipt
store. The conversation snapshot alone cannot prove a write succeeded.

```python
# Inside your locked row implementation
def journal(self, run_id):
    return self.reservations.journal(self.owner, self.thread_id, run_id)
```

For recovery, pass a unique server-generated `run_id` to `thread.run`.
The action receives that ID as `idempotency_key` when requested. Reopen the same journal on resume and recovery.
See the [approval contract](confirmation.md) and [recovery steps](execution.md).
