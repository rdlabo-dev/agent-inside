# Migrate saved threads

## Switch environments safely

Compare the old and new storage formats and tool contracts. If both are compatible and [the same users still have access to the same tools](#compatible-storage-formats), keep the contract version to carry over history and pending proposals.

If the storage formats are incompatible, or if the meaning of a tool input or the conditions for an update change, follow these steps.

1. Stop accepting new change requests in the old environment. Continue accepting decisions there for proposals already shown to users.
2. Wait for users to decide on pending proposals and finish processing those decisions, or let the proposals expire. Never reuse a previous approval with a changed tool contract.
3. For each operation with an unknown outcome, look up the receipt in the booking service by proposal ID. If a write started, check its outcome even after approval expires. A conflict alone cannot establish that the write failed.
4. Assign a new contract version to the changed tool specification. For incompatible storage formats, use separate stores or key prefixes for the two environments.
5. Test access controls, approval, rejection, and recovery with a test booking in the new environment before switching traffic.

### Compatible storage formats

To display history and receipts again, preserve the owner scope, authorized tool names, and contract version. Pending proposals and writes already claimed for execution also require the original tool ID. On a mismatch, the SDK stops before preview, execution, or recovery. It raises an exception and logs `thread_conflict` if a logger is configured. For a well-formed request that conflicts, the HTTP handler returns HTTP 409 or an SSE error event.

### Incompatible storage formats

The current SDK cannot restore v0.6.1 string snapshots, earlier chat threads, or transitional `{state, version}` records. There is no automatic conversion. Use the old SDK and original storage to recover these records, including those with custom thread IDs. Never guess a missing tool ID from the current tool list.

In the new environment, scope storage to the authenticated user and target resource. Use SDK-generated UUIDs for new conversations. The HTTP handler returns 400 for non-UUID thread IDs and legacy decision requests.

To roll back, first stop writes in the new environment and check any operations with unknown outcomes. Access the old store only with the old code.

## Changes by SDK

- [TypeScript](typescript/migration.md)
- [Python](python/migration.md)

## Report a stale revision before writing

Replace any action that returns `{ status: 'version_conflict' }` to stop a write. Import `VersionConflictError` from `@agent-inside/core` and use `throw new VersionConflictError()` in TypeScript. In Python, import it from `agent_inside` and use `raise VersionConflictError()`. Remove the conflict variant from your return type. The SDK now validates all returned values as application data, including objects with that status.

Before upgrading, search for `version_conflict` and test a stale revision at commit with zero writes and a `not_executed` receipt. If the old return value passes your output schema, the SDK can report `executed` even when nothing was written.

Only use this exception when the approved revision is stale and the app made no change. Managed actions report `not_executed`. For immediate calls with `preview: false` or `preview=False`, catch the exception in the app. If a write might have succeeded, check the original operation before retrying.
