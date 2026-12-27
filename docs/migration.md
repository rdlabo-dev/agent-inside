# Migrate saved threads

## Add reads to a saved chat

Keep the same thread ID, contract version and storage scope for the authenticated user and resource. A chat with no saved proposal, claimed write or receipt can resume with additional reads if every previously authorized tool name remains available.

- `restore` only reads the chat. The next successful save records the expanded set. After that, rolling back to fewer tools, renaming one or revoking access to one causes `thread_conflict`.
- Start a new chat for a newly authorized action. Adding an action to a saved chat causes `thread_conflict` on `restore`, `run` and `stream`, even with preview enabled. This keeps past requests from triggering the new action on a later turn. You can continue the original chat with the original tools.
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

Preserve the owner scope and contract version. Keep the authorized tool names unchanged except when [adding reads to a saved chat](#add-reads-to-a-saved-chat). Pending proposals and writes already claimed for execution also require the original tool ID. On a mismatch, the SDK stops before preview, execution, or recovery. It raises an exception and logs `thread_conflict` if a logger is configured. For a well-formed request that conflicts, the HTTP handler returns HTTP 409 or an SSE error event.

### Incompatible storage formats

The current SDK cannot restore v0.6.1 string snapshots, earlier chat threads, or transitional `{state, version}` records. There is no automatic conversion. Use the old SDK and original storage to recover these records, including those with custom thread IDs. Never guess a missing tool ID from the current tool list.

In the new environment, scope storage to the authenticated user and target resource. Use SDK-generated UUIDs or [choose a fresh UUID for the first question](reference/http.md#requests). The HTTP handler returns 400 for non-UUID thread IDs and legacy decision requests.

To roll back, first stop writes in the new environment and check any operations with unknown outcomes. Access the old store only with the old code.

## Moving from 0.x to 1.x

Before upgrading, run a copy of representative rows through the new SDK
in an isolated environment with synthetic services. Include an outstanding
proposal, a claimed operation and a completed receipt. Verify that access
is still scoped to the same user and resource, that reopening does not
write, and that only a valid decision can commit a proposal. The
[1.x compatibility guarantee](compatibility.md) starts with rows written
by 1.0.0. The pre-release fixtures cover specific earlier builds only.

Keep these versions separate.

| Value | Owner and purpose |
| --- | --- |
| SDK release | Choose the npm package or Python distribution. |
| Storage format | The SDK reads its opaque state and message records. Preserve them as supplied. |
| Agent contract version | The host identifies compatible business semantics. |
| Thread version | Storage atomically checks and advances this counter on save. |
| MCP protocol version | The client and server agree on the wire contract. |

During a rolling deployment, route each storage scope to one compatible
writer generation. Keep old instances away from rows the newer SDK has
updated unless you have verified reverse compatibility. For rollback,
drain in-flight operations, reconcile outstanding writes with the business
service and keep newer rows available to a compatible reader. Never restore
an old snapshot over a newer receipt or retry a write just because the
previous SDK cannot open the thread.

## Check nested tool inputs

Check the keys sent by existing forms and clients. A typo in a nested booking can otherwise select a default guest count. The SDK now rejects unknown keys in nested [Zod input objects](reference/typescript-tools.md) and [Pydantic input models](reference/python-tools.md) by default. If your app intentionally accepts additional fields, declare that policy on the nested object.

## Preserve numeric action inputs

Use a decimal string for exact fractional amounts such as `"70368744177664.01"` or an integer count of cents within the safe range. When the SDK receives raw model JSON it rejects decimal tokens that would change value on conversion to a floating-point number. It cannot recover digits a provider already rounded. When rechecking a proposal, the SDK treats `100` and `100.0` as the same amount. Changing the number to a string still requires a new decision.

Use strings for large identifiers. Managed action arguments and preview `changes` must contain only finite numbers with an absolute value below 2⁵³. Both SDKs can then preserve integers exactly when another worker resumes an action. For example, send `"9007199254740993"` as a string from the original source, before JavaScript can round it.

An older pending action outside that range returns `thread_conflict` on restore or approval. Reject it using the original ID or let it expire. If you change the input schema, [update the contract version](#switch-environments-safely) and ask for a new decision. Existing claims and receipts remain available for recovery.

## Changes by SDK

- [TypeScript](typescript/migration.md)
- [Python](python/migration.md)

## Report a stale revision before writing

Replace any action that returns `{ status: 'version_conflict' }` to stop a write. Import `VersionConflictError` from `@agent-inside/core` and use `throw new VersionConflictError()` in TypeScript. In Python, import it from `agent_inside` and use `raise VersionConflictError()`. Remove the conflict variant from your return type. The SDK now validates all returned values as application data, including objects with that status.

Before upgrading, search for `version_conflict` and test a stale revision at commit with zero writes and a `not_executed` receipt. If the old return value passes your output schema, the SDK can report `executed` even when nothing was written.

Only use this exception when the approved revision is stale and the app made no change. Managed actions report `not_executed`. For direct immediate calls with `preview: false` or `preview=False`, catch the exception in the app. If a write might have succeeded, check the original operation before retrying.

## Check approval separately from the operation ID

Before upgrading, find handlers that treat `actionId` or `action_id` alone as approval. Check the approved `revision` as well, then recheck permissions and terms before writing. Keep the revision and ID from the same approval. In Python, declare both parameters or omit both. Use `None` defaults for handlers that allow immediate execution.

| Execution | SDK action ID | SDK revision |
| --- | --- | --- |
| Approved proposal | Reviewed proposal ID | Approved revision |
| Immediate through an agent or MCP | Saved operation ID | Absent |
| Immediate direct function call | Absent | Absent |

Store receipts by caller scope and operation ID. If a reply is lost, use the host SDK to restore the thread. An `outcome_unknown` result now includes the saved ID. Update TypeScript mocks of this SDK result to supply `actionId`. HTTP and SSE still omit the ID for this status. [Verify the original write](reference/errors.md#when-the-outcome-is-unknown) before retrying. For older immediate writes, use the original app key if the service never received the SDK ID.
