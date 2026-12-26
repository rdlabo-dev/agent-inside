# Migrate saved threads

## Add tools to a saved chat

Keep the same thread ID, contract version and storage scope for the authenticated user and resource. A chat with no saved proposal, claimed write or receipt can resume with additional reads or actions if every previously authorized tool name remains available. Adding the first action requires a chat that already has a version.

- `restore` only reads the chat. The next successful save records the expanded set. After that, rolling back to fewer tools, renaming one or revoking access to one causes `thread_conflict`.
- When adding an action, keep preview enabled. A run that adds an authorized action and requests immediate execution fails before calling the model. Once the expanded set is saved, the host remains responsible for authorizing each immediate write.
- A saved proposal (even expired), claimed write or receipt requires the exact original set of authorized names. Use the original configuration to resolve or recover these operations. Tool availability must also stay stable throughout a saved turn.

The SDK sees authorized names. It cannot distinguish a new registration from a permission grant or detect a replacement under an existing name from the name alone. Check access in the app on every request. Start a separate thread when a change in privileges makes earlier context unsafe to reuse. Change the contract version when replacing a tool with incompatible behavior.

## Switch environments safely

Compare the old and new storage formats and tool contracts. If both are compatible and [the same users still have access to the same tools](#compatible-storage-formats), keep the contract version to carry over history and pending proposals.

If the storage formats are incompatible, or if the meaning of a tool input or the conditions for an update change, follow these steps.

1. Stop accepting new change requests in the old environment. Continue accepting decisions there for proposals already shown to users.
2. Wait for users to decide on pending proposals and finish processing those decisions, or let the proposals expire. Never reuse a previous approval with a changed tool contract.
3. For each operation with an unknown outcome, look up the receipt in the booking service by proposal ID. If a write started, check its outcome even after approval expires. A conflict alone cannot establish that the write failed.
4. Assign a new contract version to the changed tool specification. For incompatible storage formats, use separate stores or key prefixes for the two environments.
5. Test access controls, approval, rejection, and recovery with a test booking in the new environment before switching traffic.

### Compatible storage formats

Preserve the owner scope and contract version. Keep the authorized tool names unchanged except when [adding tools to a saved chat](#add-tools-to-a-saved-chat). Pending proposals and writes already claimed for execution also require the original tool ID. On a mismatch, the SDK stops before preview, execution, or recovery. It raises an exception and logs `thread_conflict` if a logger is configured. For a well-formed request that conflicts, the HTTP handler returns HTTP 409 or an SSE error event.

### Incompatible storage formats

The current SDK cannot restore v0.6.1 string snapshots, earlier chat threads, or transitional `{state, version}` records. There is no automatic conversion. Use the old SDK and original storage to recover these records, including those with custom thread IDs. Never guess a missing tool ID from the current tool list.

In the new environment, scope storage to the authenticated user and target resource. Use SDK-generated UUIDs for new conversations. The HTTP handler returns 400 for non-UUID thread IDs and legacy decision requests.

To roll back, first stop writes in the new environment and check any operations with unknown outcomes. Access the old store only with the old code.

## Changes by SDK

- [TypeScript](typescript/migration.md)
- [Python](python/migration.md)
