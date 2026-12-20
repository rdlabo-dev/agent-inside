# OpenRouter

For dedicated decisions, copy [the example callbacks](../../../examples/typescript/support/decisions.mjs) into `decisions.mjs`.

For one model, use the [table lookup](../README.md#ask-about-a-table).
To use Jev for routing and review, keep the same `tools` and use the setup below.

The [AI SDK provider](https://github.com/OpenRouterTeam/ai-sdk-provider)
handles answer generation. The [Decisions client](https://openrouter.ai/typesafe/jev-1.14)
uses Jev for routing and review. Configure both on the server.

Set `OPENROUTER_API_KEY` and `OPENROUTER_MODEL` on the server. Running a turn makes paid requests.

Choose the generation model in your application. Install `@openrouter/ai-sdk-provider` for generation and `@openrouter/sdk` for optional Jev decisions.

```js
import { createAgent } from '@agent-inside/core';
import { openRouterJev } from './decisions.mjs';
import { createOpenRouter } from '@openrouter/ai-sdk-provider';
import { OpenRouter } from '@openrouter/sdk';

const apiKey = process.env.OPENROUTER_API_KEY;
if (!apiKey) throw new Error('Set OPENROUTER_API_KEY');
const chat = createOpenRouter({ apiKey });
const client = new OpenRouter({ apiKey });
const id = process.env.OPENROUTER_MODEL;
if (!id) throw new Error('Set OPENROUTER_MODEL');
const agent = createAgent({
  model: chat(id),
  tools,
  decide: openRouterJev(client.alpha.decisions),
});
```

`openRouterJev` defaults to `typesafe/jev-1.14`. It accepts the official
client's `alpha.decisions` resource, so the app controls authentication,
timeouts and SDK updates. The alpha endpoint can change independently of chat.
Jev receives model-visible context and proposed operations for review.
Ordinary text replies skip model review.
Only expose data authorized for both services.

When OpenRouter reports costs for all samples, `usage.cost` sums them.
If any charge is missing, the total is `null`. No pricing catalog is fetched.
Check [turn.finishReason](../api.md#completion-and-recovery) and record observed usage even when generation fails.

Using [Cloudflare AI Gateway for OpenRouter](https://developers.cloudflare.com/ai-gateway/usage/providers/openrouter/)?
Set the chat provider's `baseURL` to the gateway's OpenRouter endpoint.
The Decisions client still sends its own requests separately.
