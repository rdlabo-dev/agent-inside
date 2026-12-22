# Tool · TypeScript

A read tool is a function you can call directly. Pass the same function to an [agent](agent.md) or an [MCP server](mcp.md) when you want another caller to use it.

```sh
npm install @agent-inside/core@0.3.0 zod@^4.5.4
```

The example runs on Node.js 24. It uses Zod, but you can [reuse another validator](#schemas).

## Read

Save this as `lookup.mjs` and run `node lookup.mjs`. No model or API key is required.

<!-- quickstart -->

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

## Actions

Agents and MCP require approval for changes. Calling an action as a function executes it immediately by default.

| Option | Purpose |
| --- | --- |
| `id` | Give each action a stable ID such as `booking.update`. Reads may omit it. |
| `preview` | Show the change to the person deciding. |
| `previewInChat` | Also let the model request a read-only estimate. |
| `reconcile` | Look up the receipt by action ID if the reply is lost. |

Choose one preview option. Supply `reconcile` for agents and MCP. Each agent or MCP server rejects duplicate IDs, including IDs on reads. See the [action definition](approval.md#define-an-action) and [TypeScript reference](../reference/@agent-inside.core.md#tool).

## Preview and save on one endpoint

For a form with its own approval flow, set preview mode in server code. Supply the authenticated booking as context. Accept only the input and optional hash from the client.

```ts
const update = tool({
  id: 'booking.update',
  description: 'Change the guest count',
  inputSchema: z.object({ guests: z.int().min(1).max(4) }),
  outputSchema: z.object({ guests: z.int() }),
  enabled: (booking: Booking) => booking.canChange,
  preview: ({ guests }, { context }) => context.quote(guests),
  execute: ({ guests }, { context }) => context.save(guests),
})

function submit(booking: Booking, guests: number, hash?: string) {
  return update({ guests }, { context: booking, preview: true, hash })
}
```

1. Omit the hash to get `{preview, hash}`. Show the summary, changes and any warnings. The revision stays private.
2. After confirmation, submit the same input and hash. A match executes once per call without running the preview again and returns the validated output. A mismatch returns a fresh preview. Keep the preview response shape distinct from your output.
3. Recheck access, target and current terms in your service before writing. The hash covers the tool ID and validated JSON input. Anyone can compute it. It proves neither consent nor freshness and cannot prevent replays.

If the change handler returns `{"status":"version_conflict"}`, the direct call returns only `{"status":"not_executed"}`. Refresh the record and ask for a new decision. The success schema applies only to completed writes.

Every preview must return a nonblank `summary`, a nonblank private `revision` and a nonempty `changes` object. Optional `warnings` are strings in an array. The serialized preview is limited to 16 KiB. Invalid previews cannot issue a hash.

Preview mode uses the same normalized JSON input for the hash, preview and execution. Use string keys and explicit arrays when order matters. Keep the same SDK on both requests. Agent and MCP actions also require JSON-compatible values after schema transforms. Convert class instances to plain data before returning them from a transform.

Direct calls check `enabled` and validate input and execution output. They supply no managed revision or action ID. Your app owns approval and duplicate submission handling. Use [thread approval](approval.md) for durable recovery.
