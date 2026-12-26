# Errors and cancellation

Catch tool exceptions where your app calls the SDK. Lookups, the initial preview, recalculating a preview at approval time and writes can all throw. The app decides whether to retry.

Use `VersionConflictError` from `@agent-inside/core` or `agent_inside` only when the approved revision is stale and the app has confirmed that it wrote nothing. A managed action translates this exception from the write handler into `not_executed`. Direct calls with `preview: false` or `preview=False` pass the exception to the caller. A failure during output validation can happen after a write, so check the original operation before retrying.

## When a turn stops

Catch `AgentError` from `@agent-inside/core` or `agent_inside` and inspect `reason`. Exception messages provide guidance for developers. Their wording can change, so branch on the fields. Application exceptions and cancellation propagate separately. If you receive `outcome_unknown`, check the original write.

| Exception field | Type | Availability |
| --- | --- | --- |
| `reason` | string | Always. Use the table below. |
| `limitReason` (Python `limit_reason`) | string | Optional detail for `limit`, either `request_size` or `token_budget`. |

| Reason | Recovery |
| --- | --- |
| `thread_conflict` | Check the caller’s access scope and thread ID. Concurrent saves can also cause a conflict. For a booking change, restore the latest proposal or receipt before asking for another decision. |
| `limit` | Inspect `limitReason` (Python `limit_reason`) when present. [Reduce the request or adjust the budget](context.md#limits). |
| `max_steps` | Narrow the question or reduce the number of lookups. Repeating the same request can hit the same step cap. |
| `error` | Inspect the turn log, provider response and output schema. Verify any possible write before retrying. |

## Cancellation

Abort the TypeScript request with an `AbortSignal` or cancel the Python task. Async reads and previews should pass the signal through or let `asyncio.CancelledError` propagate. Synchronous work cannot be interrupted mid-call.

The runtime claims approved writes and immediate writes made through an agent or MCP. Cancelling before the runtime claims the write prevents execution. If cancellation arrives during claim storage, the runtime settles the claim and records `not_executed` when the write was stopped. Once the runtime dispatches a claimed write, it continues execution and attempts to save the receipt even if the caller disconnects. If you have the thread ID, restore the thread to check the outcome.

Calling an action function directly with `preview: false` or `preview=False` skips the claim. Cancellation can interrupt the call, and the SDK stores no receipt. Check the service with your app request ID before retrying.

## When the outcome is unknown

The SDK returns the status `outcome_unknown` when it saved the thread before starting a write but cannot confirm the outcome. Handle this as a result status, separately from `AgentError.reason`.

Use the restored `actionId` (TypeScript) or `action_id` (Python) to look up the write in the original service under the authenticated scope. This ID identifies a claimed operation even when the agent or MCP skipped preview. It does not establish approval. A missing receipt leaves the outcome uncertain. Even a guest count matching the request does not prove that the original write succeeded.

- If the service confirms the write, show the receipt and reload the booking.
- If the service guarantees that the original write can never commit, you can ask for approval again.
- If the outcome remains uncertain, hold off on resubmitting and ask an operator to investigate. Resubmitting in a new thread creates a new proposal ID and risks applying the change twice.

Resending the same decision may return the latest result. Stale or conflicting decisions cannot trigger a write. Saving the next turn replaces the latest decision, so compare the returned ID with the original proposal ID.

See the approval guides for how to handle each restored status.

- [TypeScript](../typescript/approval.md#recover-when-no-response-arrives-after-approval)
- [Python](../python/approval.md#recover-when-no-response-arrives-after-approval)
