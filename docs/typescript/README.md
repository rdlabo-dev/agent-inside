# Quick Start · TypeScript

A table for four tonight? Define `tables` once and use it in your app, in chat and over MCP.

[Try it in the Playground without an API key](https://docs.rdlabo.dev/projects/agent-inside/playground/?demo=restaurant)

## 1. Call a tool directly

```sh
npm install @agent-inside/core zod
```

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

Give the agent the same `tables` function. This example uses `OPENAI_API_KEY` on the server and makes paid calls.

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

`tables` supplies the times. The same `storage` keeps the conversation so you can [ask “What about six?”](storage.md).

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

[Connect an MCP client](mcp.md) and call it with `{"guests": 4}` to get the same two times.

## What if the guest wants to change a booking?

The guest approves $200, but the total has gone up to $220. Agent Inside asks again before saving the change.

[Try it without an API key](https://docs.rdlabo.dev/projects/agent-inside/playground/?demo=restaurant&scenario=reapproval) · [Add approval](approval.md)
