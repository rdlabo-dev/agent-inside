# Recovery

The connection dropped after **Confirm**. Check the outcome before offering a retry.

- **Agent or MCP.** Restore the original thread. This includes form proposals submitted through an agent without a model.
- **Direct call.** Look up the submission in your service. There is no thread to restore, and a preview hash cannot tell you whether a write succeeded.

## Restore the operation

Authorize the original owner and resource again. Use the saved thread ID and fresh context.

```ts
const result = await agent.thread({ id }).restore({ context })
```

```python
result = await agent.thread(id=id).restore(context=context)
```

Update the screen from the operation result, independently of generated text.

| Result | What to do |
| --- | --- |
| Pending offer | Display the full preview and wait for an explicit decision. |
| Action completed | Show confirmation and reload the record. Retry only the read if it fails. |
| Declined or definitely not executed | Tell the guest the change was not made. |
| `outcome_unknown` | Keep the operation blocked and resolve it with the original service. |
| `thread_conflict` | Check the owner, authorized tools and contract version before reopening. |

## Verify the receipt

Each action supplies `reconcile` to look up the receipt by action ID.

- Return `completed` for a matching receipt.
- Return `not_executed` only when the original operation can never commit.
- Return `unknown` if neither is certain. A missing receipt alone is inconclusive. A crash between recording the claim and dispatching the write can still require service-side resolution.

For a public confirmation, return the same `status` and `text` fields from execution and reconciliation. Include both in the output schema. Other successful results get a generic confirmation. Keep private data out of the message because it enters the conversation.

A repeated identical decision can return the most recent receipt. A stale or opposite decision cannot write. The next saved turn replaces the last decision. See the [restart tests](../../test/journey.py).

## Stored state

Rust records completed question and answer pairs and the authorized catalog. Approval adds the current question, action ID, tool ID, call, terms and expiry. Before dispatch the operation retains just its state, action ID, tool ID, registered name and question. The question becomes part of the dialogue at resolution. Only the last action ID and status are needed for redelivery.

## Switch traffic safely

A pending offer or claimed write requires the original registered name and tool ID. A different or missing tool ID returns `thread_conflict` before preview, execution or receipt lookup. Completed receipts and history still reopen with matching ownership, catalog and contract version.

When upgrading from snapshots without tool IDs, finish pending approvals on the old deployment or ask for a new confirmation in a fresh thread. For a claimed write, **check the original service by action ID before retrying**. A conflict does not prove the write failed. Do not backfill IDs from today's catalog.

Keep incompatible deployments on separate contract versions and storage namespaces during a rolling upgrade. There is no automatic migration from earlier snapshot formats.

1. Pause new writes on the old deployment. Finish or expire its pending approvals there. Reconcile uncertain writes against the original service before retrying.
2. Keep old snapshots separate. Start 0.3 threads in a fresh storage namespace scoped to the authenticated user and resource. Never replay an old approval against a new tool.
3. Verify access, approval, rejection and recovery on a test booking before switching traffic. To roll back, pause writes and reconcile the new deployment first. Reopen only the old namespace with the old code. Check business records again before accepting a change.

[Approval](approval.md) · [TypeScript](../typescript/agent.md#approval-and-recovery) · [Python](../python/agent.md#approval-and-recovery)
