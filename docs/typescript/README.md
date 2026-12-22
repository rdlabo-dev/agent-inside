# TypeScript SDK

Node.js 24. The example uses Zod. [API reference](../api/README.md) · [Core](../core.md) · [Schemas](../guides/context.md#schemas)

```sh
npm install @agent-inside/core@0.3.0 zod@^4.5.4
```

## Tool

A public read can run without a model. Run this JavaScript example with `node lookup.mjs`.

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
console.log(await tables({ guests: 4 }))
```

Four guests get **19:00** and **20:00**. Five get **20:00** only.

## Agent

Supply a configured [model](models.md) and a record of tools keyed by name, such as `{ tables }`.

```ts
import { createAgent } from '@agent-inside/core'

const agent = createAgent({ model, tools })
const result = await agent.run('Which times are available for four?')
if (result.finishReason === 'completed') console.log(result.text)
```

[Thread](../core.md#thread) · [HTTP](../guides/http.md) · [Drafts and approval](drafts.md)

## MCP Server

`npm install @agent-inside/mcp@0.3.0`

```ts
import { createMcpServer } from '@agent-inside/mcp'

const server = createMcpServer({ name: 'restaurant', version: '1', tools })
```

Mount `server.handle` as a Fetch handler. Supply enabled tools from your app. [Authenticate requests](mcp.md) before serving the endpoint. No model is required.
