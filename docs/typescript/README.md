# Use Agent Inside in your Node.js app

Ask one question about tonight’s availability for four guests.

[Try the Playground](https://docs.rdlabo.dev/projects/agent-inside/playground/)
with **TypeScript** and **Mock model**. Select **5 guests** to see the available times
narrow to 8 pm. No installation or API key is needed.

This guide targets 0.3.0. If that version is unavailable, follow the
[installed version's README](https://www.npmjs.com/package/@agent-inside/core).

## Try a read without a model

With Core 0.3.0 or later and Node.js 22.19+, save this as `hours.mjs` and run
`node hours.mjs`. After installation it works offline.

```sh
npm install @agent-inside/core
```

```javascript
import { tool } from '@agent-inside/core';

const hours = tool({ description: 'Opening hours today', execute: () => '5 to 9 pm' });
const tools = { hours };
console.log(await tools.hours());
```

Expect `5 to 9 pm`. Replace `execute` with your own lookup. Keep `tools`
when you add a model. This read takes no arguments and needs no schema library.

## Test the agent offline

Append this to `hours.mjs` and run it again. This one-turn fixture scripts
the model's read, review and answer. The SDK dispatches the real lookup.
The second line is scripted. Test your business result directly as above.

```javascript
import { createAgent } from '@agent-inside/core';
import { defineProvider } from '@agent-inside/core/provider';

const steps = [
  { name: 'hours', args: {} },
  { name: 'decide', args: { review: { choice: 'accept' } } },
  { name: 'answer_question', args: { message: '5 to 9 pm' } },
];
const model = defineProvider({
  models: 'offline',
  async generate() {
    const call = steps.shift();
    if (!call) throw new Error('Unexpected model call');
    return { status: 'calls', calls: [call], tokens: 0 };
  },
});
const agent = createAgent({ model, tools });
const turn = await agent.run('When are you open?');
console.log(turn.text);
```

Expect `5 to 9 pm` twice. Replace only the scripted model with your
[connection](providers/README.md) for real questions. Never use a scripted
approval in production. For an HTTP test, replace the last two lines with
this block. It uses Fetch in memory, without opening a port.

```javascript
import { createAgentClient } from '@agent-inside/core/client';

const client = createAgentClient({
  endpoint: 'https://example.test/chat',
  fetch: (url, init) => agent.handle(new Request(url, init)),
});
const response = await client.send('When are you open?');
if (response.finishReason === 'completed') console.log(response.data.text);
```

## Ask about a table

For a lookup with a validated input and a live model, use Node.js 22.19+
and save the following example as `first.mjs`.

```sh
npm install @agent-inside/core 'ai@^7.1.15' '@ai-sdk/provider-utils@^5.0.96' 'zod@^4.5.4' @openrouter/ai-sdk-provider@3.1.0
```

Already have an [AI SDK model](providers/README.md#ai-sdk)? Replace the OpenRouter import and the lines from `const key` through `const model` with your server’s model setup.

Set `OPENROUTER_API_KEY` and `OPENROUTER_MODEL`
on the server. Choose a model that supports tool calls and structured output.
Run `node first.mjs`. **This makes paid requests**, including review calls.
In a TypeScript project, save it as `first.mts` and compile with NodeNext.
Keep `./first.mjs` in imports to reference the emitted module.

```js
import { createAgent, tool } from '@agent-inside/core';
import { createOpenRouter } from '@openrouter/ai-sdk-provider';
import { z } from 'zod';

const venue = {
  findTables(guests = 2) {
    if (guests > 6) return [];
    return guests <= 4 ? ['7 pm', '8 pm'] : ['8 pm'];
  },
};

export const tools = {
  tables: tool({
    description: 'Find tables tonight',
    inputSchema: z.object({ guests: z.int().min(1) }),
    execute: ({ guests }) => venue.findTables(guests),
  }),
};

if (import.meta.main) {
  const key = process.env.OPENROUTER_API_KEY;
  const id = process.env.OPENROUTER_MODEL;
  if (!key || !id) throw new Error('Set OPENROUTER_API_KEY and OPENROUTER_MODEL');
  const model = createOpenRouter({ apiKey: key })(id);

  const agent = createAgent({ model, tools });
  const turn = await agent.run('A table for four tonight?');
  if (turn.finishReason !== 'completed') throw new Error(turn.finishReason);
  console.log(turn.text);
}
```

Expect **7 or 8 pm**. To check the lookup without a model, call
`await tools.tables({ guests: 4 })`. To follow up with “For six?”,
[use a thread](conversations.md) from the first turn.

## Use it in your app

Keep `first.mjs`. Other modules can import `tools` without starting a conversation.
Replace the call to `agent.run` for the following examples. For a server,
[initialize the model once](http.md#connect-the-model).

[Share the same `tools` over MCP](mcp.md) and check that four guests get the
same times. For private availability, [bind the caller’s venue](tools.md#offer-a-tool-only-when-it-is-available)
on each request.

A lookup leaves the booking untouched. Next, [quote a change](tools.md#ask-what-would-change)
or [connect your frontend](http.md). See the [task index](../README.md) for storage and usage limits.
