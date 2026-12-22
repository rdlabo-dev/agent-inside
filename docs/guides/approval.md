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

Send both the `threadId` (the conversation) and the `actionId` (**the exact offer on screen**) when submitting a decision so a late click can never approve different terms.

## When a request is conditional or the price changes

- **Conditional requests** (e.g. “Cancel only if I get a full refund”): check the current refund in the preview and recheck it inside the write transaction in case terms changed after the preview.
- **Price changes while deciding** (e.g. ¥20,000 rises to ¥22,000):
  - **Thread approval:** the SDK repeats the preview and compares `revision`, `summary`, `changes` and `warnings`. If anything changed, it returns a new offer with a new `actionId`.
  - **Direct preview:** your service checks the approved `revision` at commit and asks again if the terms changed.

[TypeScript implementation](../typescript/approval.md) · [Python implementation](../python/approval.md)

## MCP

With MCP, the host collects approval in a trusted app UI while no model runs during confirmation. A decline returns a declined receipt, and only the status and public receipt text cross MCP.

[TypeScript server](../typescript/mcp.md#approve-a-change-in-the-host) · [Python server](../python/mcp.md#approve-a-change-in-the-host)

<a id="what-the-host-guarantees"></a>

## Production checklist

Before shipping approval flows to production, verify that your host enforces these guarantees:

- **Access:** Rebuild authenticated `context` on every call and scope the service and store to the original owner and resource.
- **Storage:** Provide durable storage with an exclusive per-thread lock across workers. Each save—including the claim written before dispatch—must commit before returning (the SQLite examples separate the lock from the data transaction).
- **Versioning:** Bump the contract `version` (and MCP server version) whenever the meaning of a stored operation changes. A mismatch returns `thread_conflict`.
- **Atomic commit:** In one atomic operation, recheck current permissions and the approved `revision`, and deduplicate writes by `actionId` (or your submission ID). Return `{ status: "version_conflict" }` only when no effect occurred; raise an error for uncertain outcomes and [restore the thread](recovery.md).
- **MCP disconnect recovery:** Record the `threadId` before waiting for a decision. After a disconnect, [restore the original thread](recovery.md#restore-the-operation) instead of repeating `tools/call`, which would create a separate offer. Tool arguments and MCP elicitation alone cannot establish authenticated user approval.
