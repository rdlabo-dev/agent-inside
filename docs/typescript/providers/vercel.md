# Vercel AI Gateway

For a dedicated decision service, copy the relevant callback from [the application example](../../../examples/typescript/support/decisions.mjs) into `decisions.mjs`.

Keep the `tools` from the [table lookup](../README.md#ask-about-a-table).
Pass the AI SDK model to `createAgent` to send the conversation through your gateway.

Install core with `ai@^7.1.15` and `zod@^4.5.4`. Set `AI_GATEWAY_API_KEY` on
the server. This example takes an explicit Gateway API key, including on
Vercel. It makes paid requests. No OpenRouter or Workers credentials are
needed.

The provider can be shared across
requests. Create the tools and thread for the authorized conversation.

```js
import { createAgent } from '@agent-inside/core';
import { createGateway } from 'ai';
import { vercelDecisions } from './decisions.mjs';

const key = process.env.AI_GATEWAY_API_KEY;
if (!key) throw new Error('Set AI_GATEWAY_API_KEY');
const gateway = createGateway({ apiKey: key });
const agent = createAgent({ model: gateway('openai/gpt-6-luna'), decide: vercelDecisions(key), tools });
const thread = agent.thread();
const turn = await thread.run('A table for four tonight?');
console.log(turn.text, turn.usage.totalTokens, turn.usage.cost);
```

For a server, replace the sample venue with a user-scoped reader.
[Bind the thread store](../conversations.md#continue-a-thread) to the
same user and tenant before resuming across requests.

The example sends classification and review to `typesafe-ai/jev` through
[Vercel's Decisions API](https://vercel.com/docs/ai-gateway/sdks-and-apis/openai-decisions).
AI SDK 7 handles generation and tool calls.

Reported Gateway charges include decisions and generations. If any charge
is unavailable, the whole turn's cost is `null`.
