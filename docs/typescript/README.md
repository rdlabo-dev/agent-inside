# Use Agent Inside in your Node.js app

Ask for a table for four, then change the party size without repeating the question.

[Try the Playground](https://docs.rdlabo.dev/projects/agent-inside/playground/)
with **TypeScript** and **Mock model**. Select **5 guests** to see the available times
narrow to 8 pm. No installation or API key is needed.
[Compare chat and MCP locally](../README.md#compare-chat-and-mcp-offline) or [try approval](../README.md#run-the-booking-demo-offline).

## Ask about a table

**Published package** · Run `npm install @agent-inside/core` in your app
and follow the [npm version’s example](https://www.npmjs.com/package/@agent-inside/core)
for its supported providers and dependencies.

**Example below** · Use Node.js 22.19+ at the repository root. The workspace
builds Core and MCP together and installs the matching AI SDK and OpenRouter
provider. Save `first.mjs` in that directory.

```sh
npm ci
```

Already have an [AI SDK model](providers/README.md#ai-sdk)? Replace the OpenRouter import and the lines from `const key` through `const model` with your server’s model setup.

Set `OPENROUTER_API_KEY` and `OPENROUTER_MODEL`
on the server. Choose a model that supports tool calls and structured output.
Run `node first.mjs`. **This makes paid requests**, including review calls.
In a TypeScript project, save it as `first.mts` and compile with NodeNext.
Keep `./first.mjs` in imports to reference the emitted module.

```js
import { ToolKind, tool } from '@agent-inside/core';
import { bindTools } from '@agent-inside/core/tools';
import { createAgent } from '@agent-inside/core/ai-sdk';
import { createOpenRouter } from '@openrouter/ai-sdk-provider';
import { z } from 'zod';

const venue = {
  findTables(guests = 2) {
    if (guests > 6) return [];
    return guests <= 4 ? ['7 pm', '8 pm'] : ['8 pm'];
  },
};

export const tools = bindTools({
  tables: tool({
    kind: ToolKind.Read,
    enabled: true,
    description: 'Find tables tonight',
    inputSchema: z.object({ guests: z.int().min(1) }),
    outputSchema: z.array(z.string()),
    execute: ({ guests }) => venue.findTables(guests),
  }),
});

if (import.meta.main) {
  const key = process.env.OPENROUTER_API_KEY;
  const id = process.env.OPENROUTER_MODEL;
  if (!key || !id) throw new Error('Set OPENROUTER_API_KEY and OPENROUTER_MODEL');
  const model = createOpenRouter({ apiKey: key })(id);

  console.log(await tools.tables({ guests: 4 }));
  const agent = createAgent({ model, tools });
  const chat = agent.thread();
  for (const question of ['A table for four tonight?', 'For six?']) {
    const turn = await chat.run(question);
    if (turn.finishReason !== 'completed') throw new Error(turn.finishReason);
    console.log(turn.text); // “7 or 8 pm” then “Only 8 pm”
  }
}
```

The first answer should offer 7 and 8 pm. The second should offer only 8 pm.
Wording can vary. Change `guests <= 4` to `guests <= 6` and repeat the
conversation. Both parties should now have the same choice.

Now replace the second question with “For six tomorrow?” The sample
only knows tonight’s times. Check that the answer explains this limit
and makes no claim about tomorrow. See [how review works](../architecture.md#the-turn-loop).

## Use it in your app

Restore `guests <= 4` and “For six?” before continuing. Keep `first.mjs`. Other modules can
import `tools` without starting a conversation. For snippets using `agent` or `model`,
replace the question loop inside `if (import.meta.main)`. For a server,
[initialize the model once](http.md#connect-the-model).

[Share the same `tools` over MCP](mcp.md) and check that four guests get the
same times. For private availability, [bind the caller’s venue](tools.md#offer-a-tool-only-when-it-is-available)
on each request.

A lookup leaves the booking untouched. Next, [quote a change](tools.md#ask-what-would-change)
or [connect your frontend](http.md). See the [task index](../README.md) for storage and usage limits.
