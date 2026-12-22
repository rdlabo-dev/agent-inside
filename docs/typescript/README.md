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

## Schemas

`inputSchema` validates the argument object. `outputSchema` defines what callers can see. Keep private data out of the result.

Direct reads accept [Standard Schema V1](../concepts/standards.md#standard-schema-and-json-schema), including async validators. For chat, structured output and MCP, choose a schema that also implements Standard JSON Schema V1. `agent.handle` uses the same tool schemas as `agent.run`.

- Model inputs use draft-07. Tool results and MCP use draft-2020-12.
- Zod objects retain strict key checking. Configure other validators to reject extra fields when required.
- Keep transforms deterministic and their output representable as a schema. Approval validates the original input again.

## Context and permissions

Anyone can ask for public opening times. Only the signed-in guest should see their own booking. Pass the guest’s authorized booking details through `context`.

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

Derive `context` from the authenticated request. Set `enabled` explicitly for MCP and reserve `enabled: true` for public data. Recheck access in the business service when the operation runs.

## Actions

A read returns data. An action proposes a change and waits for [approval](drafts.md).

| Option | Purpose |
| --- | --- |
| `preview` | Show the change to the person deciding. |
| `previewInChat` | Also let the model request a read-only estimate. |
| `reconcile` | Look up the receipt by action ID if the reply is lost. |

Choose one preview option. Check the approved revision at commit. See the [booking implementation](../../test/booking.ts) and [TypeScript reference](../api/@agent-inside.core.md#tool).
