# Tool · TypeScript

Call a read tool directly, let an [agent](agent.md) call it or expose it over [MCP](mcp.md). This example runs on Node.js 24 with Zod.

```sh
npm install @agent-inside/core@0.3.0 zod@^4.5.4
```

## Read

Save this code as `lookup.mjs` and run `node lookup.mjs`. No model or credentials are required.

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

## Context and permissions

Set `enabled` explicitly for MCP. Reserve `enabled: true` for public data. For a private `booking` tool, use `enabled: (ctx: Context) => ctx.allowed` and pass the signed-in caller’s context separately.

```ts
await booking({}, { context })
```

Derive context from the authenticated request. Limit its service clients to authorized operations and recheck access at execution. See the [private booking example](../../test/tools.ts).

## Schemas

`inputSchema` validates the argument object. `outputSchema` defines the public result. Exclude private fields before returning data.

Direct calls accept async [Standard Schema V1](https://standardschema.dev/) validators. Model tools, structured replies and MCP also require Standard JSON Schema V1. `agent.handle` and `agent.run` use the same schemas. See [HTTP with ArkType](../../test/standard.mjs).

Zod objects retain strict key checking. Configure other validators to reject undeclared fields when needed. Model inputs use draft-07. Results and MCP use draft-2020-12. Keep transforms deterministic with a representable output schema so approval can revalidate the input.

## Actions

A change requires human approval. Use `preview` for confirmation only or `previewInChat` to share a read-only estimate in chat. Check the approved revision at commit and supply `reconcile` to resolve uncertain writes by action ID.

[Approval and recovery](drafts.md) · [TypeScript reference](../api/@agent-inside.core.md#tool)
