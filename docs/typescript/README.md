# Use Agent Inside in your Node.js app

Ask for a table for four, then change the party size without repeating the question.

[Try the Playground](https://docs.rdlabo.dev/projects/agent-inside/playground/)
with **TypeScript** and **Mock model**. Select **5 guests** to see the available times
narrow to 8 pm. No installation or API key is needed.

## Ask about a table

```sh
npm install @agent-inside/core 'ai@^7.1.15' '@ai-sdk/provider-utils@^5.0.96' 'zod@^4.5.4' @openrouter/ai-sdk-provider@3.1.0
```

Already have an [AI SDK model](providers/README.md#ai-sdk)? Pass it directly to `createAgent` and skip the OpenRouter setup.

To try the whole conversation in one file, use Node.js 22.19+ and save the
following as `first.mjs`. Set `OPENROUTER_API_KEY` and `OPENROUTER_MODEL`
on the server. Choose a model that supports tool calls and structured output.
Run `node first.mjs`. **This makes paid requests**, including review calls.

```js
import { ToolKind, tool } from '@agent-inside/core';
import { bindTools } from '@agent-inside/core/tools';
import { createAgent } from '@agent-inside/core/ai-sdk';
import { createOpenRouter } from '@openrouter/ai-sdk-provider';
import { z } from 'zod';

const key = process.env.OPENROUTER_API_KEY;
const id = process.env.OPENROUTER_MODEL;
if (!key || !id) throw new Error('Set OPENROUTER_API_KEY and OPENROUTER_MODEL');
const model = createOpenRouter({ apiKey: key })(id);

const venue = {
  findTables(guests = 2) {
    if (guests > 6) return [];
    return guests <= 4 ? ['7 pm', '8 pm'] : ['8 pm'];
  },
};

const tools = bindTools({
  tables: tool({
    kind: ToolKind.Read,
    enabled: true,
    description: 'Find tables tonight',
    inputSchema: z.object({ guests: z.int().min(1) }),
    outputSchema: z.array(z.string()),
    execute: ({ guests }) => venue.findTables(guests),
  }),
});

console.log(await tools.tables({ guests: 4 }));
const chat = createAgent({ model, tools }).thread();
for (const question of ['A table for four tonight?', 'For six?']) {
  const turn = await chat.run(question);
  if (turn.finishReason !== 'completed') throw new Error(turn.finishReason);
  console.log(turn.text); // “7 or 8 pm” then “Only 8 pm”
}
```

The first answer should offer 7 and 8 pm. The second should offer only 8 pm.
Wording can vary. Change `guests <= 4` to `guests <= 6` and repeat the
conversation. Both parties should now have the same choice.

Now replace the second question with “For six tomorrow?” The sample
only knows tonight’s times. Check that the answer explains this limit
and makes no claim about tomorrow. See [how review works](../architecture.md#the-turn-loop).

## Use it in your app

Replace the sample venue with [a lookup scoped to the caller](http.md#pass-private-context-to-a-read).
Keep [each guest’s conversation](conversations.md) private.
You can [limit token use per guest](usage.md) and
[share the lookup with external assistants over MCP](mcp.md).

[Connect the browser](http.md) or [return typed data](structured.md) to your screen.

A lookup never holds a table. To change a booking, [ask for approval](confirmation.md).
