# Tool · TypeScript

## tool()

The key in `tools: { tables }` names the tool for chat and MCP.

| Property | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `id` | string | Actions | None | Stable identifier, unique within a registry. |
| `enabled` | Boolean or predicate | MCP | [By caller](#context-and-permissions) | Check the current caller’s context. |
| `preview` | Function | Actions | Read only | Compute the [offer](approval.md#define-an-action) without writing. |
| `description` | string | Yes | — | Explain when to call the tool. |
| `inputSchema` | Object schema | Yes | — | Validate arguments. |
| `outputSchema` | Schema | Yes | — | Validate the public result. |
| `execute` | Function | Yes | — | Run the operation with validated arguments. |

Both handlers accept validated input and `{ context, signal }` and may return a promise. Approved writes also receive `actionId` and `revision`. The callable exposes `id`, `description`, `enabled`, `inputSchema` and `outputSchema`.

## Schemas

Direct reads accept [Standard Schema V1](../concepts/standards.md#standard-schema-and-json-schema), including async validators. For chat, structured output and MCP, choose a schema that also implements Standard JSON Schema V1. `agent.handle` uses the same tool schemas as `agent.run`.

- Model inputs use draft-07. Tool results and MCP use draft-2020-12.
- Zod objects retain strict key checking. Configure other validators to reject extra fields when required.
- Keep transforms deterministic and their output representable as a schema. Approval validates the original input again.

## Context and permissions

| `enabled` | Direct read | Chat | MCP |
| --- | --- | --- | --- |
| Omitted | Allowed | Available | Registration fails |
| `true` | Allowed | Available | Available |
| `false` | Denied | Hidden | Hidden |
| Predicate | Allowed if true | Visible if true | Visible if true |

Use `true` for public data. For private bookings, derive [`context`](../guides/context.md) from the signed-in guest and recheck access in your service.

```ts
const booking = tool({
  description: 'Read my booking time',
  enabled: (ctx: { allowed: boolean; time: string }) => ctx.allowed,
  inputSchema: z.object({}),
  outputSchema: z.string(),
  execute: (_, { context }) => context.time,
})

await booking({}, { context })
```

A direct call needs only that tool's context. When you register several tools, `createAgent` and [`createMcpServer`](mcp.md#share-permissions-across-callers) infer one context that satisfies all of them. For example, if `booking` needs `allowed` and `time` and a second tool needs `venueId`, supply all three fields for the signed-in guest. TypeScript checks for missing fields. Use [`ToolServices<typeof tools>`](../reference/@agent-inside.core.md#toolservices) if you need to name the combined type.

## Direct calls

Reads accept `context`, `logger` and `signal`. The remaining options apply to actions.

Pass the input first and options second. Reads return a promise of validated output. For a decision, omit the original arguments. For recovery, pass the thread ID to the action’s `restore` method. Calls that request approval return a [Result](agent.md#result). Restore can also return `null`.

| Property | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `context` | App-defined | If needed | None | Current permissions and services. |
| `storage` | [Thread storage](approval.md#thread-storage) | Proposal, decision and restore | None | Scope to the caller and resource. |
| `version` | string | No | Tool’s `id` | Contract version for stored actions. |
| `preview` | Boolean | No | `true` | Request approval on a new proposal. |
| `approvalTimeoutMs` | Integer | No | 900000 | Positive lifetime in milliseconds per offer. |
| `actionId` | string | Decision | — | Identify the pending offer. |
| `action` | string | Decision | — | `approve` or `reject`. |
| `threadId` | string | Restore | — | Thread to reopen. |
| `logger` | [Logger](../guides/context.md#observing-calls) | No | None | Observe direct calls. |
| `signal` | AbortSignal | No | None | Cancel a call before commit. Omit on restore. |

## Actions

Actions request approval by default. Pass scoped `storage` to the function or agent. Only set `preview: false` in trusted host code when the app authorizes immediate execution.

For estimates, register a read that returns the price. Each agent or MCP server rejects duplicate IDs, including IDs on reads. See the [action definition](approval.md#define-an-action) and [TypeScript reference](../reference/@agent-inside.core.md#tool).

## Request approval

[Submit a form without a model](approval.md#request-approval-from-a-form) or [use chat](approval.md#request-approval-from-chat). Both use the same [confirmation and recovery flow](approval.md#confirm-or-decline).

Submit JSON arguments. A schema transform can return a valid `Date` or plain JSON values. The SDK saves the original input and validates it again on approval. Keep transforms deterministic and bind all material terms to the revision.

Reads and previews receive the caller’s signal when available. Once an approved write starts, the SDK finishes recording its outcome even if the caller disconnects.

### Version conflicts

If the revision changed and nothing was written, return `{"status":"version_conflict"}`. The caller receives `{"status":"not_executed"}`. Get a fresh preview and ask again.

Immediate calls return validated output or `{"status":"not_executed"}`. Omit the version and timeout. They supply no approved revision or action ID. Use [thread approval](approval.md) for durable recovery.
