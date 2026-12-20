# Pause and resume an action

A guest wants to change a reservation from two to three. Show the change
from ¥11,500 to ¥15,500 before saving. If the price changes during approval, ask again. The booking
service must check the caller’s permissions and the version in the same transaction.

If the model proposes a change but only a lookup runs, the agent reports
that no action was taken and asks for clarification. This also applies
when the model misread a question as a request to change the booking.
Use the booking service’s receipt to show a confirmed change.

[Run the offline demo](../README.md#run-the-booking-demo-offline) to see
the preview and a retried approval with one saved change.

## Define the action

Reuse the [booking preview and update](tools.md#preview-a-change). The
action receives the approved revision as a keyword-only `expected_version`.
Keep the booking, operation ID and current authority in trusted context.

## Register once, decide per request

For a web app, [accept messages and decisions on one route](http.md#confirm-a-change).
The loop below shows the same decisions inside a single process.

Bind a [locking conversation store](store-recipes.md#bind-the-operation-journal)
with a journal for each run. Use a unique server-generated run ID as the
booking service’s operation ID. Keep both the thread ID and run ID for recovery.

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

The preview expires after five minutes. Check `turn.interrupt.expires_at` in Unix milliseconds. An expired approval returns `thread_conflict` on `resume`. Send a new message to request a fresh quote.
The thread must first cancel the exact pending entry in the journal and save the conversation.
If a write was claimed, use `recover` to check its outcome before continuing. A decision for a discarded preview returns `invalid_request`.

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

The [recovery example](examples.md#inspect-a-recovery) shows how a lost response is reconciled.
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
Automatic expiry, `discard` and a negative `resume` require `journal.cancel(expected, replacement)` to atomically compare
the entire pending record and persist the supplied replacement unchanged on a match.
A human refusal records `declined` so the same decision can be acknowledged even after
the deadline. Expiry and discard record `cancelled`. Return literal `True` on success. Recheck ownership in that transaction.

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
