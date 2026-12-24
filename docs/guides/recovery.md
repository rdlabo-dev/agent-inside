# Recovery

Catch tool exceptions where you call the SDK. A read or initial preview can throw. A decision can also throw during the fresh preview or approved write. Your app decides whether to retry.

If the connection drops after **Confirm**, the booking might already have changed. Keep the thread ID and the displayed action ID in the authorized session before sending the decision.

- **Chat.** Restore the original thread with the agent.
- **Function, form or MCP.** Call `restore` on the same action with the thread ID, scoped storage and original contract version. For MCP, use the server version.
- **Immediate writes.** Supply an app request ID for deduplication. If you lose the first response before receiving a thread ID, look up the submission in your service before retrying.

## Stopped turns

Catch `AgentError` from `@agent-inside/core` or `agent_inside` and inspect `reason`. The exception message suggests a next step for developers. Branch on the fields, as the wording can change. Application exceptions and cancellation propagate separately. A returned `outcome_unknown` is a signal to verify the original write.

| Exception field | Type | Availability |
| --- | --- | --- |
| `reason` | string | Always. Use the table below. |
| `limitReason` (Python `limit_reason`) | string | Optional detail for `limit`, either `request_size` or `token_budget`. |

| Reason | Next step |
| --- | --- |
| `thread_conflict` | Check caller scope and the thread ID. A concurrent save can also cause a conflict. For an action, restore the latest offer or receipt before deciding again. |
| `limit` | Inspect `limitReason` (Python `limit_reason`) when present. [Reduce the request or adjust the budget](context.md#limits). |
| `max_steps` | Narrow the question or reduce the number of lookups. Repeating the same request can hit the same step cap. |
| `error` | Inspect the turn log, provider response and output schema. Verify any possible write before retrying. |

## Cancellation

Abort the TypeScript request with an `AbortSignal` or cancel the Python task. Async reads and previews should pass the signal through or let `asyncio.CancelledError` propagate. Synchronous work cannot be interrupted mid-call.

The runtime claims approved writes and immediate writes made through an agent or MCP. Cancelling before the runtime claims the write prevents execution. If cancellation arrives during claim storage, the runtime settles the claim and records `not_executed` when the write was stopped. Once the runtime dispatches a claimed write, it continues execution and attempts to save the receipt even if the caller disconnects. If you have the thread ID, restore the thread to check the outcome.

Calling an action function directly with `preview: false` or `preview=False` skips the claim. Cancellation can interrupt the call, and the SDK stores no receipt. Check the service with your app request ID before retrying.

## Restore the operation

Authorize the original owner and resource again. Use the saved thread ID and fresh context.

```ts
const result = await agent.restore(threadId, { context, storage })
```

```python
result = await agent.restore(thread_id, context=context, storage=storage)
```

Chat restore returns the latest saved result together with `history`. This is a [bounded conversation](context.md), typically at most 16 KiB, plus the question for a pending or unresolved change. A receipt can outlive its question. Imported `prior`, attachments, tool traces and private revisions are not separate messages. If a structured answer was saved, its restored output is text. Keep a separate archive if you need every message.

A standalone tool restores only its operation. It returns `null` or `None` when there is no current operation.

Match the receipt to the action ID you submitted before showing success. If a reply containing a new offer was lost, display the restored preview and ask again. Never apply the old decision to the new ID.

| Result | What to do |
| --- | --- |
| `pending` | Display the full preview and wait for an explicit decision. |
| `executed` | Show confirmation and reload the record. Retry only the read if it fails. |
| `rejected` or `not_executed` | Tell the guest the change was not made. |
| `outcome_unknown` | Keep the operation blocked and resolve it with the original service. |
| `completed` | Show the saved answer once. It is already in the conversation. |
| `status` is `null` or `None` | Show the retained history. The offer expired or the latest reply was too large to retain. |
| Exception with `thread_conflict` in the log | Check the owner, authorized tools and contract version before reopening. |

## Verify the receipt

If the SDK saved a receipt before the reply was lost, `restore()` returns that receipt. If it saved only the claim, `restore()` returns `outcome_unknown` without calling your tool. The process could have stopped before dispatch or after the service committed. The original thread stays blocked even after the offer expires.

Check the original operation in your service using the action ID you saved before approval.

- If the service confirms the change, show the result and refresh the booking.
- If the service guarantees the original write can never commit, you can request a fresh approval on a new thread.
- Otherwise, keep the change on hold and hand it off for investigation. A missing receipt or a matching guest count alone cannot establish what happened. A new thread gets a new action ID and could duplicate a previous write.

For a public confirmation, return `status: "completed"` and `text` from execution. Include both in the output schema. Other successful results get a generic confirmation. Keep private data out of the message because it enters the conversation.

A repeated identical decision can return the most recent receipt. A stale or opposite decision cannot write. The next saved turn replaces the last decision. See the [restart tests](../../test/journey.py).

## Stored state

Rust records completed question and answer pairs and the authorized catalog. Approval adds the current question, action ID, tool ID, call, terms and expiry. Before dispatch the operation retains just its state, action ID, tool ID, registered name and question. The question becomes part of the dialogue at resolution. Only the last action ID and status are needed for redelivery.

## Switch traffic safely

A pending offer or claimed write requires the original registered name and tool ID. A different or missing tool ID stops the operation before preview, execution or restore. The SDK raises an exception. A configured turn logger reports `thread_conflict`. HTTP returns 409 for a valid conflicting request or an SSE error event. Completed receipts and history still reopen with matching ownership, catalog and contract version.

For v0.4.0 chat threads, keep the same storage scope, authorized tools and contract version.

- **Pending** — A bare UUID action ID cannot be approved or rejected on the new deployment. Finish the decision on the old deployment or wait until expiry. Once expired, restore returns no offer and a new question can continue the UUID thread. Ask for a fresh decision on any new offer.
- **Claimed** — Restore returns `outcome_unknown`. Check the original service before starting another write, even after expiry.
- **Receipt** — Restore reads the saved result without executing the action again. Keep the original action ID for receipt lookup.

For custom thread IDs, use SDK restore for receipts and claims. Start a new conversation with an SDK-generated UUID for further questions. HTTP rejects non-UUID thread IDs and old decision bodies with 400.

When upgrading from snapshots without tool IDs, finish pending approvals on the old deployment or ask for a new confirmation in a fresh thread. For a claimed write, **check the original service by action ID before retrying**. A conflict does not prove the write failed. Do not backfill IDs from today's catalog.

### Incompatible storage formats

For incompatible deployments, use separate contract versions and storage namespaces during a rolling upgrade. There is no automatic migration from earlier snapshot formats.

1. Pause new writes on the old deployment. Finish or expire its pending approvals there. Verify uncertain writes against the original service before retrying.
2. Keep old snapshots separate. Start new threads in a fresh storage namespace scoped to the authenticated user and resource. Never replay an old approval against a new tool.
3. Verify access, approval, rejection and recovery on a test booking before switching traffic. To roll back, pause writes and verify any uncertain writes on the new deployment first. Reopen only the old namespace with the old code. Check business records again before accepting a change.

[Approval](approval.md) · [TypeScript](../typescript/agent.md#approval-and-recovery) · [Python](../python/agent.md#approval-and-recovery)
