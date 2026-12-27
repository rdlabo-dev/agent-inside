# Quick start (TypeScript)

Define `tables` once to answer “Can you seat four tonight?” and use it in your app, chat, and MCP.

## Install

<!-- text=readme-dependencies -->
Install Agent Inside and Zod.

```sh id=quickstart-install-core
npm install @agent-inside/core zod
```

## Define a tool

Create a [conversation store](storage.md) for the current user with `memoryStorage()`. Use `tool()` to define `tables`, a function that returns available times tonight for a given party size.

```ts id=quickstart-define-tables
import { memoryStorage, tool } from '@agent-inside/core'
import { z } from 'zod'

const storage = memoryStorage()

const tables = tool({
  description: 'Check table availability tonight',
  enabled: true,
  inputSchema: z.object({ guests: z.int().positive() }),
  outputSchema: z.array(z.string()),
  execute: ({ guests }) => guests > 6 ? [] : guests <= 4 ? ['19:00', '20:00'] : ['20:00'],
})
```

## Use the tool
### 1. Call the tool directly

Call `tables` to find out when a party of four can get a table. Pass the same `storage` you’ll use for chat. A direct lookup leaves the store untouched.

```ts id=quickstart-call-tables
const times = await tables({ guests: 4 }, { storage })
console.log(times.join(', ')) // 19:00, 20:00
```

### 2. Use the tool in chat

Pass an OpenAI model and `tables` to `createAgent()` to ask the same question in chat. Your provider may charge for model calls.

```sh id=quickstart-install-openai
npm install @ai-sdk/openai
```

[Create an OpenAI API key](https://platform.openai.com/api-keys) and set the `OPENAI_API_KEY` environment variable.

```sh
export OPENAI_API_KEY='your-api-key'
```

<!-- text=readme-api-key -->
The `openai()` function reads the key from this variable automatically.

```ts id=quickstart-chat
import { createAgent } from '@agent-inside/core'
import { openai } from '@ai-sdk/openai'

const agent = createAgent({ model: openai('gpt-4.1'), tools: { tables } })
const reply = await agent.run('Can you seat four tonight?', { storage })
if (reply.status === 'completed') {
  console.log(reply.output)
}
```

Example response

> We have tables at 7 pm and 8 pm.

The first message and reply are now saved in memory. To [continue the conversation](agent.md#run-the-agent), pass the same `storage` and the `threadId` from the reply.

### 3. Expose the tool over MCP

Pass `tables` to `createMcpServer()` so external AI apps that support MCP can check availability. The server needs no model or API key.

```sh id=quickstart-install-mcp
npm install @agent-inside/mcp
```

```ts id=quickstart-mcp-server
import { createMcpServer } from '@agent-inside/mcp'

const server = createMcpServer({
  name: 'restaurant',
  version: '1',
  tools: { tables },
})
```

<!-- text=readme-serve-mcp -->
Mount the handler `request => server.handle(request)` at `/mcp`. [Call the tool from an MCP client](../examples/typescript-mcp.md#call-the-tool) and check that a party of four gets `19:00` and `20:00`.

## Summary

Your app, chat agent, and MCP server all call the same `tables` function. When availability rules change, you only need to update them in one place.

### Learn more

| Goal | Guide |
| --- | --- |
| Reuse existing functions and control access per user | [Tools](tools.md) |
| Add AI chat to your app | [Agents](agent.md) |
| Save conversation history and execution state in a database | [Storage](storage.md) |
| Ask for approval before running a tool | [Approval](approval.md) |
| Control access to your MCP server | [MCP authentication and authorization](authorization.md) |
