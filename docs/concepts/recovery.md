# Recovery

If the connection drops while a booking is being saved, reopen the original thread under the same authorized owner and call `restore`. Do not repeat the write. Use the result to update the screen separately from generated text.

| Result | What to do |
| --- | --- |
| Pending offer | Display the full preview and wait for an explicit decision. |
| Action completed | Show confirmation and reload the record. Retry only the read if it fails. |
| Declined or definitely not executed | Tell the guest the change was not made. |
| `outcome_unknown` | Keep the operation blocked and resolve it with the original service. |
| `thread_conflict` | Check the owner, authorized tools and contract version before reopening. |

## Verify the receipt

Every action supplies `reconcile` to look up its receipt by action ID. Return `completed` only for a matching receipt, or `not_executed` only when the original operation can never commit. A missing receipt alone proves neither. Even a crash after the durable claim but before dispatch can need service-side resolution.

For a public confirmation, return the same `status` and `text` fields from execution and reconciliation. Include both in the output schema. Other successful results get a generic confirmation. Keep private data out of the message because it enters the conversation.

A repeated identical decision can return the most recent receipt. A stale or opposite decision cannot write. The next saved turn replaces the last decision. See the [restart tests](../../test/journey.py).

## Switch traffic safely

1. Pause new writes on the old deployment. Finish or expire its pending approvals there. Reconcile uncertain writes against the original service before retrying.
2. Keep old snapshots separate. Start 0.3 threads in a fresh storage namespace scoped to the authenticated user and resource. Never replay an old approval against a new tool.
3. Verify access, approval, rejection and recovery on a test booking before switching traffic. To roll back, pause writes and reconcile the new deployment first. Reopen only the old namespace with the old code. Check business records again before accepting a change.

[Developer guide](../README.md)
