# Quick Start · TypeScript

A table for four tonight? Define `tables` once and use it in your app, in chat and over MCP.

[Try it in the Playground without an API key](https://docs.rdlabo.dev/projects/agent-inside/playground/?demo=restaurant)

## Install

```sh
npm install @agent-inside/core zod
```

## 1. Call a tool directly

The first lookup runs without an API key.

<!-- quickstart ts -->

```ts
import { memoryStorage, tool } from '@agent-inside/core'
import { z } from 'zod'

const storage = memoryStorage()

const tables = tool({
  description: 'Find tables tonight',
  enabled: true,
  inputSchema: z.object({ guests: z.int().positive() }),
  outputSchema: z.array(z.string()),
  execute: ({ guests }) => guests > 6 ? [] : guests <= 4 ? ['19:00', '20:00'] : ['20:00'],
})

const times = await tables({ guests: 4 }, { storage })
console.log(times.join(', ')) // 19:00, 20:00
```

For six guests, only `20:00` is available.

> On 0.6.1, use `tables({ guests: 4 })` for the direct call.

## 2. Use the tool in chat

Set `OPENAI_API_KEY` on the server. Hosted calls may incur charges.

```sh
npm install @ai-sdk/openai
```

```ts
import { createAgent } from '@agent-inside/core'
import { openai } from '@ai-sdk/openai'

const agent = createAgent({ model: openai('gpt-4.1'), tools: { tables } })
const reply = await agent.run('A table for four tonight?', { storage })
if (reply.status === 'completed') console.log(reply.output)
```

> We have tables at 7 PM and 8 PM.

[Ask “What about six?”](storage.md) with the same `storage`.

## 3. Expose the tool over MCP

Register `tables` directly. The MCP server needs no model or API key.

```sh
npm install @agent-inside/mcp
```

```ts
import { createMcpServer } from '@agent-inside/mcp'

const server = createMcpServer({
  name: 'restaurant',
  version: '1',
  tools: { tables },
})
```

Mount `request => server.handle(request)` at `/mcp`. [Call `tables` from an MCP client](../examples/typescript-mcp.md).

## Change a booking

If the total changes from $200 to $220 before approval, Agent Inside asks again.

[Try it without an API key](https://docs.rdlabo.dev/projects/agent-inside/playground/?demo=restaurant&scenario=reapproval) · [Add approval](approval.md)
