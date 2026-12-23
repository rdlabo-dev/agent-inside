# Approval

## Who asks for confirmation?

| How you call the action | What happens |
| --- | --- |
| Function, form, chat or MCP | By default the SDK saves an offer and checks its terms again when the guest approves it. |
| Host sets `preview: false` or `preview=False` | The handler runs without an offer, approved revision or approval ID. The host is responsible for confirmation and duplicate prevention. |

Set this option only in trusted app code. Never copy it from a request body or model output. It applies to every action available in that run or MCP registration. Keep checks on identity, permissions and mutable business conditions in the write transaction.

Use [TypeScript](../typescript/approval.md#request-approval-from-a-form) or [Python](../python/approval.md#request-approval-from-a-form) to request approval from an existing form without a model.

## Thread approval

A guest has a booking for two. A price lookup answers the first question. The action uses the same pricing rules to prepare the offer.

| What happens | What the guest sees | Saved party size |
| --- | --- | --- |
| “What would four cost?” | A ¥20,000 estimate | 2 |
| “Change my booking to four.” | An offer to review | 2 |
| The guest confirms and the service commits | A receipt for the change | 4 |

## What the user approves

Show the target, changes, warnings and expiry for every thread offer. Offers expire after 15 minutes by default. The host can set a different duration per run in [TypeScript](../typescript/approval.md#set-the-approval-window) or [Python](../python/approval.md#set-the-approval-window). Declining closes the offer without dispatching a write.

Upgrade every worker that can reopen a thread before setting a custom duration. Older runtimes reject pending offers with the new duration field. Leaving the option unset keeps the existing storage format.

Use the thread ID to reopen the conversation. Submit the decision with the action ID of **the offer on screen**.

### Upgrading existing integrations

New action IDs are opaque strings (currently 76 characters) containing the thread ID. Use text columns for idempotency keys and receipts, check downstream length limits and keep IDs out of logs. A thread ID or action ID grants no access. Scope storage to the authenticated owner and resource before loading a row. Pass scoped storage on each request. For MCP actions, configure a factory that derives storage from the trusted caller context. Using one unscoped store across users can expose history and approvals.

<a id="when-a-request-is-conditional"></a>
<a id="when-the-price-changes"></a>

## When a request is conditional or the price changes

For “Cancel only if I get a full refund”, proceed only if the preview confirms a full refund. Check again in the write transaction.

Suppose the price for four rises from $200 to $220 while the guest is deciding.

The SDK repeats the preview and compares the revision, summary, changes and warnings. Show the new offer and ask again with its new action ID.

[TypeScript implementation](../typescript/approval.md) · [Python implementation](../python/approval.md)

## MCP

Record the thread ID before asking for a decision. Show the complete offer in a trusted app UI. If the terms change, restore the original thread in your app to show the new offer and collect a new decision.

No model runs during confirmation. A decline returns a declined receipt. MCP receives only the status and public receipt text for the decision.

[TypeScript server](../typescript/mcp.md#approve-a-change-in-the-host) · [Python server](../python/mcp.md#approve-a-change-in-the-host)

<a id="what-the-host-guarantees"></a>

## Production checklist

### All changes

- **Access.** Rebuild authenticated context for each call. Scope the service and any stored data to the original owner and resource.
- **Commit.** In one transaction, recheck permissions and the approved revision, then deduplicate the write by action ID or your app’s submission ID. Return success only after commit. The SDK validates the result against the output schema.
- **Recovery.** Return `{"status":"version_conflict"}` only when nothing was written. If the outcome is uncertain, raise an error. For direct calls, check the service receipt by submission ID. For agents and MCP, [restore the original thread](recovery.md#restore-the-operation).

### Agents and MCP

- **Storage.** Use durable storage with an exclusive per-thread lock across workers. Each save must commit before returning, including the claim before dispatch. The SQLite examples separate the lock from the data transaction.
- **Versioning.** Change the contract version when the meaning of a stored operation changes. MCP uses the server version. A mismatch raises an exception. A configured turn logger reports `thread_conflict`. Resolve pending changes with the original version.
- **MCP approval.** Collect the authenticated user’s decision in the host. Tool arguments and MCP elicitation alone cannot establish approval.
- **MCP disconnects.** Restore the thread with the same tools, owner, storage and contract version. Repeating `tools/call` creates a separate offer.
