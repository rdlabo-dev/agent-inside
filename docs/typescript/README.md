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

Agents and MCP require approval for changes. Calling an action directly checks `enabled` and validates the input, then executes immediately by default.

| Option | Purpose |
| --- | --- |
| `id` | Give each action a stable ID such as `booking.update`. Reads may omit it. |
| `preview` | Show the change to the person deciding. |
| `previewInChat` | Also let the model request a read-only estimate. |
| `reconcile` | Look up the receipt by action ID if the reply is lost. |

Choose one preview option. Supply `reconcile` for agents and MCP. Each agent or MCP server rejects duplicate IDs, including IDs on reads. See the [action definition](approval.md#define-an-action) and [TypeScript reference](../reference/@agent-inside.core.md#tool).

## Preview and save on one endpoint

For a booking of one to four guests, use the same endpoint to show a price and save the change. Set preview mode on the server. Accept only the guest count and optional hash from the client. Your app supplies the authenticated booking.

```ts
import { tool } from '@agent-inside/core'
import { z } from 'zod'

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

Return a nonblank `summary`, a nonblank private `revision` and a nonempty `changes` object from `quote`. Optional `warnings` are an array of strings. The serialized preview must fit in 16 KiB. Invalid previews produce no hash.

Call `await submit(booking, 4)`. Show the summary, changes and warnings in `preview`. Keep the returned `hash` for the next request. The revision stays private.

| Guest decision | Server call | Result |
| --- | --- | --- |
| Confirm four | `await submit(booking, 4, hash)` | Run `save` without another quote and return the validated result. |
| Edit to three | `await submit(booking, 3, hash)` | Show the new preview and ask again. |
| Cancel | No call | The booking stays unchanged. |

**Changing `guests` from 4 to 3 changes the hash.** Here, `guests` is the only input. If the restaurant raises its price for four, the same input still matches the old hash.

Anyone can compute the hash from the tool ID and validated JSON input. In `save`, verify consent, booking, access and current terms, and prevent duplicate writes.

If the revision changed and nothing was written, return `{"status":"version_conflict"}`. The caller receives `{"status":"not_executed"}`. Get a fresh preview and ask again.

Use the same SDK for both requests. Preview mode passes normalized JSON to both callbacks. Use string keys and explicit arrays when order matters. Keep the success output distinct from `{preview, hash}`.

Agent and MCP actions also require JSON-compatible values after schema transforms. Convert class instances to plain data before returning them from a transform.

Direct calls supply no managed revision or action ID. Use [thread approval](approval.md) for durable recovery.
