# Tool API reference (TypeScript)

## Properties of `tool()`

| Property | Type | Required | Default | Purpose |
| --- | --- | --- | --- | --- |
| `id` | string | When defining `preview` | None | Stable identifier, unique within a registry. |
| `description` | string | Yes | — | Explain when to call the tool. |
| `enabled` | Boolean or function | MCP | [Depends on caller](#access-control-and-visibility) | Controls access. The function receives `context`. |
| `inputSchema` | Object schema | Yes | — | Validate arguments. |
| `outputSchema` | Schema | Yes | — | Validate the result. |
| `preview` | Function | For approval | No approval step | Compute a [proposal](../typescript/approval.md#ask-for-approval-before-running-a-tool) without writing. |
| `execute` | Function | Yes | — | Run the operation with validated arguments. |

The returned function exposes `id`, `description`, `enabled`, `inputSchema` and `outputSchema`. See the [TypeScript signatures](@agent-inside.core.md#tool).

## Access control and visibility

| `enabled` | Direct read | Chat | MCP |
| --- | --- | --- | --- |
| Omitted | Allowed | Available | Registration fails |
| `true` | Allowed | Available | Available |
| `false` | Denied | Hidden | Hidden |
| Function | Allowed if true | Visible if true | Visible if true |

A denied direct call throws `Error: Access denied` before `execute` runs. [Check permissions in the tool](../typescript/tools.md#3-control-access-with-enabled) even when your app hides the corresponding button.

When you [register multiple tools](../typescript/tools.md#use-multiple-tools), the agent and MCP server infer a type that combines the requirements of all tools. If a booking lookup needs `userId` and `permission` and a venue search needs `venueId`, pass all three properties together. You can annotate `context` with [`ToolServices<typeof tools>`](@agent-inside.core.md#toolservices).

For a read, the tool description includes the output schema. The SDK omits generic schemas such as `z.json()` that add no constraints or descriptions. Include only fields the caller may see, such as guest count and price for their booking.

For an action, the model sees the description and input schema. The SDK keeps `outputSchema` out of the model request and uses it to validate the result after `execute`.

## Registration name, `id` and `actionId`

| Identifier | Example | Purpose |
| --- | --- | --- |
| Registration name | `updateBooking` in `tools: { updateBooking }` | The name a model or MCP client calls. |
| `id` | `'booking.update'` | Identifies the tool across requests. Required when defining `preview`. |
| `actionId` | `result.actionId` | Identifies one operation. For decisions, use the ID the user reviewed. |

Keep the registration name and tool ID unchanged when resuming a saved conversation. Agents and MCP servers reject duplicate IDs, including those assigned to lookups.

## Arguments to `preview` and `execute`

Both handlers receive validated input as the first argument and an object with the following properties as the second. Either handler can return a promise.

| Property | Type | Availability |
| --- | --- | --- |
| `context` | App-defined | Value supplied by the app for this call. |
| `signal` | AbortSignal | When available for lookups, previews and immediate writes. |
| `revision` | string | Approved writes only. Identifies the reviewed terms. |
| `actionId` | string | Approved writes and immediate agent or MCP writes. Use for receipt lookup. An ID alone does not prove approval. |

Once an approved write starts, the SDK continues through recording the result even if the caller disconnects.

## Properties for direct calls

| Property | Type | Required | Default | Purpose |
| --- | --- | --- | --- | --- |
| `context` | App-defined | If needed | None | Current permissions and services. |
| `storage` | [ThreadStorage](../typescript/storage.md) | Proposal, decision and restore | None | Keep proposals and receipts for the authorized caller. |
| `version` | string | No | Tool’s `id` | Use the same contract version for proposal, decision and restore. |
| `preview` | Boolean | No | `true` | Request approval for a new change. |
| `approvalTimeoutMs` | Integer | No | 900000 | Positive lifetime in milliseconds per proposal. |
| `actionId` | string | Decision | — | Identifies the displayed proposal. |
| `action` | string | Decision | — | Pass `approve` or `reject`. |
| `logger` | [Logger](logging.md) | No | None | Observe the current call. |
| `signal` | AbortSignal | No | None | Request cancellation before commit. Omit for restore. |

## Direct call arguments and return values

Each call returns a promise. The examples below assume the app supplies the current `context` and, for saved actions, the same scoped `storage`.

### Look up a booking

`getBooking({ bookingId: 'B42' }, { context, storage })` returns the validated output. You can pass `logger`, `signal` and `storage`. A direct read never accesses the store.

### Request approval

`updateBooking({ guests: 4 }, { context, storage })` returns a [Result](typescript-agent.md#result). When its status is `pending`, display the proposal. Submit JSON arguments. The SDK saves the original input and validates it again on approval.

Use finite numbers in preview changes. The SDK rejects `NaN` and infinite amounts before saving a proposal.

For a direct proposal, TypeScript infers JSON fields from `preview`. For example, returning `changes: { seats }` with a numeric `seats` lets you use `result.changes.seats.toFixed()` after checking `result.status === 'pending'`. A direct approval that needs a new decision runs the current preview again, so it has the same type. Check the shape of changes from a restore or chat before using them.

### Approve or reject

`updateBooking({ actionId, action: 'approve', context, storage })` returns a [Result](typescript-agent.md#result). Pass a single object and omit the original arguments. Use `'reject'` if the guest declines. A new `pending` result requires another decision. Only `executed` confirms a write.

### Restore

`updateBooking.restore(threadId, { context, storage })` takes the thread ID (a string) as its first argument. It returns the saved result or `null` when the thread has no current operation.

### Execute immediately

The `preview` function in a tool definition computes a proposal. Passing `preview: false` at call time skips this step. Only trusted host code may set it when the app authorizes immediate execution. Direct immediate calls receive no SDK action ID. Use your app’s request ID to prevent duplicate writes.

For example, `updateBooking({ guests: 4 }, { context, storage, preview: false })` requires a handler that accepts writes without a revision or action ID. The [approval example](../typescript/approval.md#ask-for-approval-before-running-a-tool) deliberately rejects such calls. Omit `version` and `approvalTimeoutMs`. The call returns validated output. If the handler throws `VersionConflictError`, catch it in the app. Use [approval with storage](../typescript/approval.md) when you need durable recovery.

## Schemas

Direct reads accept [Standard Schema V1](../concepts/standards.md#standard-schema-and-json-schema), including async validators. For chat, structured output and MCP, choose a schema that also implements Standard JSON Schema V1. `agent.handle` uses the same tool schemas as `agent.run`.

- The SDK uses draft-07 for model inputs and draft-2020-12 for tool results and MCP.
- Zod 4 Classic input objects reject unknown keys by default, including nested booking details and objects in arrays. For extensible nested data, declare a catchall or use `z.looseObject`. Passing a Zod object directly as `inputSchema` keeps the top-level argument list strict.
- The SDK preserves the schema inside `.catch()` because introducing a validation error there could replace a valid guest count with the fallback. Avoid fallbacks on fields that require a person’s decision.
- For intersections, Zod Mini or other validators, set the unknown-key policy in your schema. If you accept any input before a pipe, check the result explicitly, for example with `z.unknown().pipe(z.strictObject({ guests: z.int() }))`.
- Keep transforms deterministic and their output representable as a schema. Inputs to a booking update can transform to valid `Date` objects or plain JSON values.
