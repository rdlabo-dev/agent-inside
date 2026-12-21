# Pause and resume an action

[Run the booking demo and check its output](../README.md#run-the-booking-demo-offline).
In your app, show the guest the exact preview and collect a new decision
if the terms change. [Check access and retries before launch](../README.md#before-accepting-real-changes).

## Define the action

Inside [`async with connect() as model:`](README.md), replace the lookup agent
and its first run. Use `booking_tools` from the [booking preview and update](tools.md#preview-a-change). The
action receives the approved revision as a keyword-only `expected_version`.
Keep the booking and current authority in trusted context.

## Register once, decide per request

For a web app, [accept messages and decisions on one route](http.md#confirm-a-change).
The loop below shows the same decisions inside a single process.

Bind a [locking conversation store](store-recipes.md#shared-storage).
The SDK saves the pending offer and claim in the locked snapshot and
supplies the action's keyword-only `idempotency_key`. Your `show_confirmation`
function displays the preview and returns the guest’s explicit yes or no.

```python
agent = Agent(model, tools=booking_tools, storage=conversations, version="booking-v1")
thread = agent.thread()
turn = await thread.run("Change my booking to three", context=ctx)
while turn.interrupt is not None:
    approved = await show_confirmation(turn.interrupt.preview)
    turn = await thread.resume(interrupt_id=turn.interrupt.id, approved=approved, context=ctx)
if turn.action_status == "completed":
    print("Booking saved")
else:
    print(turn.text)
```

A declined decision also finishes the turn. For this approval flow, show a
saved booking only when `turn.action_status == "completed"`. On `declined`
or `not_executed`, keep the original booking. If the outcome is unknown,
[check the receipt](#resume-the-operation).

The preview expires after five minutes. Check `turn.interrupt.expires_at` in Unix milliseconds. An expired approval returns `thread_conflict` on `resume`. Send a new message to request a fresh quote.
The thread must first cancel the exact pending entry in the journal and save the conversation.
If a write was claimed, resubmit the same approval to check its outcome. A decision for a different preview returns `invalid_request`. Reversing a recorded decision for the same preview returns `thread_conflict`.

Show the full summary, changes and any warnings. Collect an explicit decision
in your app. Never interpret a message from the model as the guest’s approval.
On a separate request, [reopen the thread](conversations.md#resume-an-action)
and pass fresh context for the same guest, booking and operation. The runtime
checks the pending record, access and preview again. A changed price requires
another decision. The service must enforce the approved revision at commit.

## Restore the approval screen

Restore the same public fields as the HTTP response without calling the model,
preview function or write handler.

```python
thread = agent.thread(id=thread_id)
offer = await thread.pending(context=ctx)
public_offer = offer.to_dict() if offer else None
```

A missing, expired or inaccessible offer returns `None`. A claimed write
serializes to only `status="outcome_unknown"` and `interruptId`. Hide the decision buttons. Retry the original approval to reconcile
the receipt. Never submit a new write while the outcome is unknown.

## Resume the operation

By default, the locked row needs only load and save. For a write that can
lose its response, use `@tool(preview=quote, reconcile=lookup)`. The SDK
calls `lookup(*, idempotency_key, context)` after an exact retry of a claimed
write. Return `"completed"` after verifying the matching business receipt,
`"not_executed"` only if no effect is possible, or `"unknown"` when unsure.
For a custom confirmation return `{"status": "completed", "text": receipt}`.
A verified completion without text uses `Action completed.`
A confirmed non-execution has `finish_reason="completed"` and
`action_status="not_executed"`. Check the action status before showing success.
An unknown receipt keeps the claim and returns `thread_conflict` in chat. Retry the same approval after the business service is available.
The SDK cannot infer success from a missing receipt.

### Separate operation ledger

If your application already has a ledger, the row can supply `journal(run_id)`. Chat uses the explicit decision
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

See the [SQLite reservation tests](../../sdk/python/tests/test_agent.py) for versioned writes.

## Cancel before dispatch

To refuse a change, send the displayed interrupt ID with `approved=False`.
Closing the page leaves the decision open. Once the write has been claimed,
check its outcome before offering another change.

For an MCP operation, the host owns cancellation.
Automatic expiry and a negative `resume` require `journal.cancel(expected, replacement)` to atomically compare
the entire pending record and persist the supplied replacement unchanged on a match.
A human refusal records `declined` so the same decision can be acknowledged even after
the deadline. Expiry records `cancelled`. Return literal `True` on success. Recheck ownership in that transaction.

If the first offer failed before the ledger accepted it, the next turn can
retire the unused operation ID with `journal.cancel(None, replacement)`.
Insert only if the ID is unused and ownership matches. Preserve any claim.

Keep the cancelled record under the original ID so retries return `cancelled`.
A stale decision or a claim cannot be cancelled this way. Reconcile any
claimed operation before starting a new one. Closing a stream or declining
an MCP approval recheck does not cancel an existing business operation.
