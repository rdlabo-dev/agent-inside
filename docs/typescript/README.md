# Quick Start · TypeScript

Find a table for four. Then give chat and an MCP client the same lookup.

## 1. Call a tool directly

Use Node.js 24. You can run this step without an API key.

```sh
npm install @agent-inside/core zod
```

Save this as `restaurant.mts`.

<!-- quickstart ts -->

```ts
import { tool } from '@agent-inside/core'
import { z } from 'zod'

const tables = tool({
  description: 'Find tables tonight',
  enabled: true,
  inputSchema: z.object({ guests: z.int().positive() }),
  outputSchema: z.array(z.string()),
  execute: ({ guests }) => guests > 6 ? [] : guests <= 4 ? ['19:00', '20:00'] : ['20:00'],
})

const times = await tables({ guests: 4 })
console.log(times.join(', ')) // 19:00, 20:00
```

```sh
node restaurant.mts
```

You should see `19:00, 20:00`. Try six guests and only `20:00` remains.

## 2. Use the tool in chat

Set `OPENAI_API_KEY` in your server environment. This example makes paid model calls.

```sh
npm install @ai-sdk/openai
```

Append this to `restaurant.mts` and run `node restaurant.mts` again.

```ts
import { createAgent, memoryStorage } from '@agent-inside/core'
import { openai } from '@ai-sdk/openai'

const storage = memoryStorage()
const agent = createAgent({ model: openai('gpt-4.1'), tools: { tables } })
const reply = await agent.run('A table for four tonight?', { storage })
if (reply.status === 'completed') console.log(reply.output)
```

> We have tables at 7 PM and 8 PM.

The wording can vary. `tables` supplies the times. `memoryStorage()` keeps the conversation in memory so you can [ask a follow-up](storage.md).

## 3. Expose the tool over MCP

For MCP alone, skip step 2. The server needs no model or API key.

```sh
npm install @agent-inside/mcp
```

Append this to `restaurant.mts`.

```ts
import { createMcpServer } from '@agent-inside/mcp'

const server = createMcpServer({
  name: 'restaurant',
  version: '1',
  tools: { tables },
})
```

The server now has a public `tables` tool. [Connect an MCP client](mcp.md) and call it with `{"guests": 4}` to get the same two times.

## What if the guest wants to change a booking?

The guest approves $200, but the total has gone up to $220. Agent Inside asks again before saving the change.

[Try it without an API key](https://docs.rdlabo.dev/projects/agent-inside/playground/?demo=restaurant&scenario=reapproval) · [Add approval](approval.md)
