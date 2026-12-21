# Implement a conversation store

## Test a restart

[Run the SQLite example](../../examples/python/thread.py) with
`python -I examples/python/thread.py`. It reopens the database in a second agent and answers a follow-up using the completed turn. Expect
`Four seats.` followed by `Yes, four.`

## Shared storage

For completed turns, including typed answers, use `Agent(model, tools=tools, storage=store)`. For [action approvals](confirmation.md), bind a version before the first turn. The host supplies
an async context manager `store(thread_id)` holding an exclusive lock
across the turn. It yields an object with async `load()` and `save(snapshot)`.
Load returns the saved dictionary or `None` for a new conversation. Each save
must commit independently, including when the rest of the turn is interrupted.
Only open an ID after authorizing it against the current session. For versioned
actions with tool previews, the locked snapshot holds the operation record.
Protect this private data and persist each save before returning.

Test two workers with the same owner and thread. Pause the first after
loading, then start the second. It must wait until the first releases the
lock and see the committed snapshot. Repeat with a failure after a save.
The save should survive and the second worker should still acquire the lock.

## Bind the operation journal

To use an existing separate ledger, expose `journal(run_id)`. Return the durable
journal for this owner, thread and operation. Reopening the same key must
find the same record. Use the application's existing transaction and receipt
store. The conversation snapshot alone cannot prove a write succeeded.

```python
# Inside your locked row implementation
def journal(self, run_id):
    return self.reservations.journal(self.owner, self.thread_id, run_id)
```

The SDK generates a run ID and passes it to the action as `idempotency_key`
when requested. Reopen the same journal on each decision.

## Upgrading a store

Finish pending decisions and reconcile claims with the original worker before
switching formats. Rows with a legacy `checkpoint` return `thread_conflict`.
After verifying that no write or offer remains, migrate completed history under
the lock. Never clear an unresolved record or run old and new workers on the same row.
