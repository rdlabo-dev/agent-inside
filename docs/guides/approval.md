# Approval

A guest with a booking for two asks what dinner for four would cost. The [booking example](../../test/booking.ts) uses the same pricing function for a quote and for a change.

| What happens | What the guest sees | Saved party size |
| --- | --- | --- |
| “What would four cost?” | A ¥20,000 estimate | 2 |
| “Change my booking to four.” | An offer to review | 2 |
| The guest confirms and the service commits | A receipt for the change | 4 |

## What the user approves

Show the full preview, including the target, changes, warnings and expiry. The runtime gives the guest 15 minutes to decide. A refusal closes the offer without dispatch.

The thread ID identifies the conversation. The action ID identifies **the offer on screen**. Send that ID with the decision. Looking up the latest offer when someone clicks could apply their decision to different terms.

## When a request is conditional

For “Cancel only if I get a full refund”, check the current refund in the preview. Stop if the refund is unknown or partial, even if the reviewer accepts the request. Repeat the check in the write transaction in case the terms changed after the last preview.

## When the price changes

Suppose the price rises while the confirmation screen is open. Approval runs the preview again and compares the revision, summary, changes and warnings. If the terms differ, show the new offer and wait for a fresh decision.

## What the host guarantees

- **Access.** Rebuild authenticated context for each call. Scope the service and store to the original owner and booking, even if the current screen changes.
- **Storage.** Provide an exclusive thread lock and durable storage. Each save must commit before it returns, including the claim recorded before dispatch. The SQLite examples separate the lock from the data transaction.
- **Versioning.** Change the contract version when the meaning of a stored operation changes.
- **Commit.** In one atomic operation, check current permissions, check the approved revision and enforce uniqueness of the action ID. Return success only after committing. The SDK validates the result against the output schema.

Return `{status: "version_conflict"}` only when the service has ruled out any effect. Raise an error for an uncertain outcome and [check the original receipt](recovery.md).

[TypeScript implementation](../typescript/approval.md) · [Python implementation](../python/approval.md)

## MCP

Record the thread ID before waiting for a decision. Show the complete offer in a trusted app UI. Tool arguments and MCP elicitation alone cannot establish the authenticated user's approval.

No model runs during confirmation. A decline returns a declined receipt. Only status and public receipt text cross MCP for the decision.

The server version identifies the stored contract. A mismatch returns `thread_conflict`. Resolve pending changes with the original version. After a disconnect, **do not repeat `tools/call`**. A new call creates a separate offer. [Restore the original thread](recovery.md#restore-the-operation) with the same tools, owner, storage and contract version.

[TypeScript server](../typescript/mcp.md#approve-a-change-in-the-host) · [Python server](../python/mcp.md#approve-a-change-in-the-host)
