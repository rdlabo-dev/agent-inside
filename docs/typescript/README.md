# Get started with TypeScript

Calculate the price of dinner for four. Start locally without a model key, a server or a source checkout. Then reuse `total` in chat or MCP.

## Wrap your own function

With Node.js 24, install the core package and Zod for this example. Save the code as `lookup.mjs` and run `node lookup.mjs`.

```sh
npm install @agent-inside/core@0.3.0 zod@^4.5.4
```

```js
import { tool } from '@agent-inside/core'
import { z } from 'zod'

const price = guests => guests * 5000
const total = tool({
  description: 'Dinner price in yen',
  inputSchema: z.object({ guests: z.int().positive() }),
  outputSchema: z.int(),
  execute: ({ guests }) => price(guests),
})
console.log(await total({ guests: 4 }))
```

It prints **20000**. Your app can call this [read tool](../concepts/tools.md) without a model.

## Ask in chat

Append this example to the lookup file. This step uses a paid model. Set `OPENAI_API_KEY` on your server. To stay offline, [run the comparison](#compare-chat-and-mcp-offline).

`npm install @ai-sdk/openai@4`

```js
import { createAgent } from '@agent-inside/core'
import { openai } from '@ai-sdk/openai'

const agent = createAgent({ model: openai('gpt-4.1'), tools: { total } })
const reply = await agent.run('What would dinner for four cost in yen?')
if (reply.finishReason !== 'completed') throw new Error(reply.finishReason)
console.log(reply.text)
```

Run the file again. The answer should quote ¥20,000. The model chooses the wording. For follow-ups, start with `const thread = agent.thread()` and use `await thread.run(question)` for every turn. See [how the agent loop works](../concepts/agent-loop.md). [Use shared storage](../concepts/agent-loop.md#choose-a-conversation-lifetime) to reopen a thread across requests.

## Expose the same lookup over MCP

Start from the offline lookup only. Leave out the chat block so loading the server never starts a paid model call. For this public price, add `enabled: true` inside `tool({ ... })`. Private tools need a permission check against the authenticated caller. Append the server setup to the lookup file.

`npm install @agent-inside/mcp@0.3.0`

```js
import { createMcpServer } from '@agent-inside/mcp'

const server = createMcpServer({ name: 'dinner', version: '1', tools: { total } })
```

Mount `server.handle` as a Fetch handler. [Authenticate requests](mcp.md) before serving the endpoint. An MCP client can call `total` with `{"guests": 4}` to get ¥20,000.

## Compare chat and MCP offline

In a source checkout, [build the SDKs](../../BUILD.md#build-and-check) and run `node test/lookup.mjs`. Only the model is scripted. Change the price in [the lookup](../../test/tools.ts) and run it again.

For four guests, the app, chat and MCP all return **19:00 and 20:00, ¥20,000**. The private note stays inside the service.

## Approve and recover a change

Start with the [booking tools](../../test/booking.ts). [Preview the change, ask for approval and restore a lost reply](drafts.md#from-a-question-to-a-confirmed-change). Use the service receipt to confirm a write.

## Use your existing server

For a Hono app on Workers, mount the agent inside the authenticated route. With the chat agent above, use `app.post('/chat', c => agent.handle(c.req.raw))`. The `workerd` package condition selects a static Wasm import. If you bundle manually, enable that condition and include the imported `.wasm` as a compiled module.

Send JSON by POST. Request `text/event-stream` for progress events. The handler uses `Accept` weights, defaults to JSON and returns 406 before running the agent if neither format is acceptable.

## Reuse a TypeScript schema

Direct tools accept [Standard Schema V1](https://standardschema.dev/) validators, including async ones. For model tools, structured answers and MCP, use a schema that also implements Standard JSON Schema V1. See the [ArkType example](../../test/standard.mjs). The HTTP handler requires Zod 4.5.4 or later in the 4.x series.

Define tool arguments as objects. Zod objects retain strict key checking. With other validators, configure the schema to reject undeclared fields when needed. Model calls use draft-07 for inputs. Tool results and MCP use draft-2020-12. Use transforms with a representable output schema and keep them deterministic so approval can revalidate the original input.

## Next steps

- [Draft, edit and approve a change in an existing form](drafts.md)
- [Model connections, files and typed replies](models.md)
- [Protect MCP and approve changes](mcp.md)
- [Page through results and understand conversation limits](../../BUILD.md#paging-and-conversation-limits)
- [Serve chat over HTTP](../../BUILD.md#app-http-endpoint)
- [Differences from the previous SDK](migration.md)
