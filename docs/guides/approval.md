# Approval

## Who asks for confirmation?

| How you call the action | What happens |
| --- | --- |
| Direct call | The handler runs immediately. Your app collects any required approval first. |
| Direct call with preview mode | A missing or mismatched hash returns a preview. A match runs the handler without another preview. |
| Agent or MCP | The SDK saves an offer. Your app asks the guest to decide. The SDK checks the terms again on approval. |

The SDK computes `hash` by applying SHA-256 to the JSON array `[toolId, normalizedInput]` after input validation.

A form that calls `agent.run(proposal)` uses thread approval even without a model.

## Thread approval

A guest has a booking for two.

| What happens | What the guest sees | Saved party size |
| --- | --- | --- |
| “What would four cost?” | A ¥20,000 estimate | 2 |
| “Change my booking to four.” | An offer to review | 2 |
| The guest confirms and the service commits | A receipt for the change | 4 |

## What the user approves

Show the target, changes, warnings and expiry for every thread offer. Offers expire after 15 minutes, and declining closes the offer without dispatching a write.

Use the thread ID to reopen the conversation. Submit the decision with the action ID of **the offer on screen**.

<a id="when-a-request-is-conditional"></a>
<a id="when-the-price-changes"></a>

## When a request is conditional or the price changes

For “Cancel only if I get a full refund”, proceed only if the preview confirms a full refund. Check again in the write transaction.

Suppose the price for four rises from ¥20,000 to ¥22,000 while the guest is deciding.

- **Thread approval.** The SDK repeats the preview and compares the revision, summary, changes and warnings. Show the new offer and ask again with its new action ID.
- **Direct preview.** Your service checks the approved revision at commit. If the terms changed, show a fresh quote and ask again.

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
- **Versioning.** Change the contract version when the meaning of a stored operation changes. MCP uses the server version. A mismatch returns `thread_conflict`. Resolve pending changes with the original version.
- **MCP approval.** Collect the authenticated user’s decision in the host. Tool arguments and MCP elicitation alone cannot establish approval.
- **MCP disconnects.** Restore the thread with the same tools, owner, storage and contract version. Repeating `tools/call` creates a separate offer.
