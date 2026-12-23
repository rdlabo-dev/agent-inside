# Tool · TypeScript

A read tool is a function you can call directly. Pass the same function to an [agent](agent.md) or an [MCP server](mcp.md) when you want another caller to use it.

```sh
npm install @agent-inside/core zod
```

The example runs on Node.js 24. It uses Zod, but you can [reuse another validator](#schemas).

## Read

Save this as `lookup.mjs` and run `node lookup.mjs`. No model or API key is required.

<!-- quickstart js -->

```js
import { tool } from '@agent-inside/core'
import { z } from 'zod'

const tables = tool({
  enabled: true,
  description: 'Find tables tonight',
  inputSchema: z.object({ guests: z.int().positive() }),
  outputSchema: z.array(z.string()),
  execute: ({ guests }) => guests <= 4 ? ['19:00', '20:00'] : ['20:00'],
})
const times = await tables({ guests: 4 })
console.log(times.join(', ')) // 19:00, 20:00
```

The lookup returns two times for four guests. For six, `await tables({ guests: 6 })` returns only `["20:00"]`.

## tool()

The key in `tools: { tables }` names the tool for chat and MCP.

| Option | Purpose |
| --- | --- |
| `description` | Tell the model when to use the tool. |
| `inputSchema` | Validate arguments supplied by the caller. |
| `outputSchema` | Validate the public result. |
| `execute` | Call your service with validated arguments. |
| `enabled` | [Control access](#context-and-permissions) for each caller. |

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

## Actions

Actions request approval by default. Pass scoped `storage` to the function or agent. Only set `preview: false` in trusted host code when the app authorizes immediate execution.

| Option | Purpose |
| --- | --- |
| `id` | Give each action a stable ID such as `booking.update`. Reads may omit it. |
| `preview` | Show the change to the person deciding. |

For estimates, register a read that returns the price. Each agent or MCP server rejects duplicate IDs, including IDs on reads. See the [action definition](approval.md#define-an-action) and [TypeScript reference](../reference/@agent-inside.core.md#tool).

## Request approval

[Submit a form without a model](approval.md#request-approval-from-a-form) or [use chat](approval.md#request-approval-from-chat). Both use the same [confirmation and recovery flow](approval.md#confirm-or-decline).

Return a nonblank `summary`, a nonblank private `revision` and a nonempty `changes` object from the preview. Optional `warnings` are an array of strings. The serialized preview must fit in 16 KiB.

Submit JSON arguments. A schema transform can return a valid `Date` or plain JSON values. The SDK saves the original input and validates it again on approval. Keep transforms deterministic and bind all material terms to the revision.

Direct reads and actions accept `{ context, logger, signal }`. Reads and previews receive the caller’s signal when available. Once an approved write starts, the SDK finishes recording its outcome even if the caller disconnects.

### Version conflicts

If the revision changed and nothing was written, return `{"status":"version_conflict"}`. The caller receives `{"status":"not_executed"}`. Get a fresh preview and ask again.

Immediate calls supply no approved revision or action ID. Use [thread approval](approval.md) for durable recovery.
