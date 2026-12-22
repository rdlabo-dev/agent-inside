# Approval

## Who asks for confirmation?

| How you call the action | What happens |
| --- | --- |
| Direct call | The handler runs immediately. Your app collects any required approval first. |
| Direct call with preview mode | A missing or mismatched hash returns a preview. A match runs the handler without another preview. |
| Agent or MCP | The SDK saves an offer. Your app asks the guest to decide. The SDK checks the terms again on approval. |

A form that calls `agent.run(proposal)` uses thread approval even without a model.

## Thread approval

A guest has a booking for two.

| What happens | What the guest sees | Saved party size |
| --- | --- | --- |
| “What would four cost?” | A ¥20,000 estimate | 2 |
| “Change my booking to four.” | An offer to review | 2 |
| The guest confirms and the service commits | A receipt for the change | 4 |

## What the user approves

For a thread offer, show the target, changes, warnings and expiry. The guest has 15 minutes to decide. A refusal closes the offer without dispatch.

The thread ID identifies the conversation. The action ID identifies **the offer on screen**. Send that ID with the decision. Looking up the latest offer when someone clicks could apply their decision to different terms.

## When a request is conditional

For “Cancel only if I get a full refund”, check the current refund in the preview. Stop if the refund is unknown or partial, even if the reviewer accepts the request. Repeat the check in the write transaction in case the terms changed after the last preview.

## When the price changes

Suppose the price for four rises from ¥20,000 to ¥22,000 while the guest is deciding.

- **Thread approval.** The SDK repeats the preview and compares the revision, summary, changes and warnings. Show the new ¥22,000 offer and ask again with its new action ID.
- **Direct preview.** Here the price comes from the quote. The only input, `guests`, is still 4, so the hash still matches. Your service must check the approved price or revision at commit and reject the stale quote. Ask again before saving.

The hash covers the tool ID and normalized, validated input. If the price is itself an input, changing it changes the hash. Anyone can compute the hash. Your app must verify consent, bind it to the guest and booking, and prevent duplicate writes.

## What the host guarantees

- **Access.** Rebuild authenticated context for each call. Scope the service and store to the original owner and booking, even if the current screen changes.
- **Storage.** For agents and MCP, provide an exclusive thread lock and durable storage. Each save must commit before it returns, including the claim recorded before dispatch. The SQLite examples separate the lock from the data transaction.
- **Versioning.** Change the contract version when the meaning of a stored operation changes.
- **Commit.** In one atomic operation, check current permissions, check the approved revision and deduplicate by the thread’s action ID or your app’s submission ID. Return success only after committing. The SDK validates the result against the output schema.

Return `{status: "version_conflict"}` only when the service has ruled out any effect. Raise an error for an uncertain outcome and check your service receipt. For a thread, [restore the operation](recovery.md).

[TypeScript implementation](../typescript/approval.md) · [Python implementation](../python/approval.md)

## MCP

Record the thread ID before waiting for a decision. If the terms change, restore the thread in your app to show the new offer. Show the complete offer in a trusted app UI. Tool arguments and MCP elicitation alone cannot establish the authenticated user's approval.

No model runs during confirmation. A decline returns a declined receipt. Only status and public receipt text cross MCP for the decision.

The server version identifies the stored contract. A mismatch returns `thread_conflict`. Resolve pending changes with the original version. After a disconnect, **do not repeat `tools/call`**. A new call creates a separate offer. [Restore the original thread](recovery.md#restore-the-operation) with the same tools, owner, storage and contract version.

[TypeScript server](../typescript/mcp.md#approve-a-change-in-the-host) · [Python server](../python/mcp.md#approve-a-change-in-the-host)
