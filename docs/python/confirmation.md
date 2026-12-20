# Pause and resume an action

[Run the booking demo offline](../README.md#run-the-booking-demo-offline)
before implementing storage. Watch the booking for two through three steps.

1. **Quote four.** The price is ¥19,500. Nothing is saved.
2. **Request three.** Show the change from ¥11,500 to ¥15,500. Wait for a decision.
3. **Approve and retry.** The demo simulates the click. Look for `One change saved for three guests.`

If the terms change, ask again. Check the [launch checklist](../README.md#before-accepting-real-changes)
before accepting real changes.

## Define the action

Inside [`async with connect() as model:`](README.md), replace the lookup agent
and question loop. Use `booking_tools` from the [booking preview and update](tools.md#preview-a-change). The
action receives the approved revision as a keyword-only `expected_version`.
Keep the booking, operation ID and current authority in trusted context.

## Register once, decide per request

For a web app, [accept messages and decisions on one route](http.md#confirm-a-change).
The loop below shows the same decisions inside a single process.

Bind a [locking conversation store](store-recipes.md#bind-the-operation-journal)
with a journal for each run. Use a unique server-generated run ID as the
booking service’s operation ID. Keep both the thread ID and run ID for recovery.
Build `scope` from the signed-in guest’s session. Your `show_confirmation`
function displays the preview and returns the guest’s explicit yes or no.

```python
agent = Agent(model, tools=booking_tools).threads(conversations, version="booking-v1")
scope = [tenant_id, user_id, ctx.venue_id, ctx.booking_id, ctx.membership_revision]
thread = agent.thread(scope=scope)
turn = await thread.run("Change my booking to three", context=ctx, run_id=ctx.operation_id)
while turn.interrupt is not None:
    approved = await show_confirmation(turn.interrupt.preview)
    turn = await thread.resume(
        interrupt_id=turn.interrupt.id, approved=approved, context=ctx,
    )
print(turn.finish_reason, turn.text)
```

The preview expires after five minutes. Check `turn.interrupt.expires_at` in Unix milliseconds. If `resume` returns `thread_conflict` after expiry, discard the pending run and request a fresh quote. A decision for a discarded preview returns `invalid_request`.

Show the full summary, changes and any warnings. Collect an explicit decision
in your app. Never interpret a message from the model as the guest’s approval.
On a separate request, [reopen the thread](conversations.md#resume-an-action)
and pass fresh context for the same guest, booking and operation. The runtime
checks the pending record, access and preview again. A changed price requires
another decision. The service must enforce the approved revision at commit.

## Resume the operation

The locked row supplies `journal(run_id)`. Chat uses the explicit decision
passed to `thread.resume`. [MCP](mcp.md#offer-a-change) checks approval
through the journal because the external client cannot authorize a write.

- If the action declares a [preview](tools.md#preview-a-change), both paths use that function. Otherwise `journal.preview(name, args)` reads the current revision, summary and changes.
- `journal.pending(record)` stores a deferred request or verifies an identical pending record.
  When the preview changes, atomically replace only the previous pending
  record for the same operation after checking it still matches the record loaded.
  Return literal `True` on success. Any other result, including `None`, stops the run with `thread_conflict`. Never overwrite a claim.
- `journal.claim(record)` rechecks permission and expiry, atomically claims
  the operation at its current revision and returns the acquired record
  under `claimed` with `authorized`, `valid` and `revision` facts. Return `False` if the claim fails.
- Recheck permission at commit. Store the receipt with the update. Return
  a string on success or `{"status": "version_conflict"}` if the conditional
  update failed. The run ends with `error_code="version_conflict"` and no
  pending decision. Request a fresh preview and approval on a new run. If the
  response is lost, `journal.load()` must return the saved claim so
  `journal.reconcile(call)` can look up the receipt without another write.

After a lost response, [recover the original run](execution.md#after-a-disconnect).
See the [SQLite reservation tests](../../sdk/python/tests/test_agent.py) for versioned writes.

## Cancel before dispatch

From an authenticated application route, use
`await thread.discard(run_id)`
for a checkpointed request. The conversation owner can withdraw that exact
pending request even after losing permission to execute it or after the
action contract changes. This also works if the first pending record was
saved but its acknowledgement was lost. The thread saves a comparison
key before the journal write. This never authorizes execution.

For an MCP operation, the host owns cancellation.
Both `discard` and a negative `resume` require `journal.cancel(expected, replacement)` to atomically compare
the entire pending record and persist the cancelled replacement only on a
match. Return literal `True` on success. Recheck ownership in that transaction.

If a thread stops before any journal entry exists, `discard` calls
`journal.cancel(None, replacement)`. In the same transaction, verify the
owner and insert the cancellation only if the operation ID is still unused.
An existing pending record or claim must win over this insert.

If the journal saves the cancellation but the thread store fails, retry
`discard` with the same IDs. A matching cancellation lets the thread finish
clearing its checkpoint without writing to the journal again.

Keep the cancelled record under the original ID so retries return `cancelled`.
A stale decision or a claim cannot be cancelled this way. Reconcile any
claimed operation before starting a new one. Closing a stream or declining
an MCP approval recheck does not cancel an existing business operation.
