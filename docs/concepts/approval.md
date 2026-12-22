# Approval

A guest asks to change a reservation from two to four. Show the new guest count, total price, expiry and any warnings. Let the guest confirm or decline the displayed offer.

The thread ID identifies the conversation. The action ID identifies this particular offer. Bind the decision to the ID shown on screen. Never load a newer ID when the guest clicks.

## What the host guarantees

- Use a fresh, authenticated context for each call. Scope the store and service to the authorized guest and resource. An ID and a matching tool list cannot establish identity.
- An action needs an exclusive thread lock, durable storage and a contract version. Change that version when the meaning of a stored operation changes. Each save must commit before it returns, even if a later step crashes. The SQLite fixtures separate the lock from the data transaction. Persist the action claim before dispatch.
- Show the full interrupt, including warnings and expiry. The runtime sets a 15-minute deadline. Approval repeats the preview and compares revision, summary, changes and warnings. Changed terms require a fresh interrupt. A refusal closes the offer without dispatch.
- The business service must check current authority and the expected revision and enforce uniqueness of the action ID atomically. A successful callback must mean a committed change. Return `{status: "version_conflict"}` only if the service has ruled out any effect. Other ambiguous failures must raise. Success values are checked against the action's output schema.

## When a request is conditional

Consent and eligibility are separate. For “Cancel only if I get a full refund”, the app must verify the refund against the current booking terms. A reviewer verdict or a previous assistant reply cannot establish eligibility.

Check the condition in the preview. If the refund is unknown or partial, stop without offering the cancellation. Approval runs the preview again, so the same check protects a guest who confirms after the terms change. Enforce the condition again in the write transaction to cover changes after that last preview.

## When the price changes

If the price rises before confirmation, the previous decision cannot authorize the new amount. Show the updated terms and wait for a fresh decision. A model verdict cannot approve the offer.

Keep the service scoped to the original guest and booking even if the screen changes. If the response is lost, [recover the original operation](recovery.md) before offering another change.

## MCP

The host records the thread ID before waiting, shows the full offer in a trusted UI and returns the authenticated user's decision. Never take approval from tool arguments or client elicitation alone. No model runs during confirmation. A decline returns a declined receipt. Only status and public receipt text cross MCP.

The server version identifies the stored contract. A mismatch returns `thread_conflict`. Resolve pending changes with the original version. After a disconnect, **do not repeat `tools/call`**. A new call creates a separate offer. Reopen the recorded thread and [check the receipt](recovery.md).

[TypeScript server](../typescript/mcp.md#approve-a-change-in-the-host) · [Python server](../python/mcp.md#approve-a-change-in-the-host)

[Developer guide](../README.md)
