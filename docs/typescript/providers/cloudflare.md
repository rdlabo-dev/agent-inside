# Cloudflare AI

Copy the `venue` and `tools` definitions and their `tool`, `ToolKind`, `bindTools` and Zod imports from the
[table lookup](../README.md#ask-about-a-table) into your Worker. Omit the Node.js demo and OpenRouter setup.

## Direct binding

Pass the Workers connection as the agent model.
Install `zod@^4.5.4` for the Workers AI binding. It validates the provider response without the AI SDK.
Configure your Worker's `AI` binding and `GATEWAY_ID`, then enable Jev
on the gateway. The binding handles classification, generation and review.

```js
import { createAgent } from '@agent-inside/core';
import { workersProvider } from '@agent-inside/core/cloudflare';

// Inside the authenticated Worker handler, where env is available.
const model = workersProvider(env.AI, env.GATEWAY_ID, { models: 'gpt-6-luna' });
const agent = createAgent({ model, tools });
const thread = agent.thread();
const turn = await thread.run('A table for four tonight?');
console.log(turn.text, turn.usage.totalTokens);
```

If you export the model from a TypeScript library that emits declarations,
import `type Provider` from `@agent-inside/core` and write
`export const model: Provider = workersProvider(ai, gatewayId, { models: 'gpt-6-luna' })`.
The annotation keeps internal transport types out of your library's `.d.ts` files.

Keep imports at module scope and run the example inside your handler.
Replace the sample venue with an authorized
service and [scope the store](../conversations.md#continue-a-thread)
for follow-ups. Use `turn.text` for display. Configure an [Action reply](../confirmation.md#action-replies)
to format a successful write.

To skip the AI SDK dependency entirely, use the [direct Worker handler](../../../examples/typescript/worker.mjs)
with `createAgent` and Zod 4. The restaurant app uses a [scoped reads](../tools.md#define-tools-that-share-a-scope)
over the same Workers transport.

Pass one unprefixed model ID or supply `models: { routine, reasoning, advanced }`. The binding adds `openai/` at dispatch.
Your gateway must have access to the selected models. Choose tiers on the connection.
For custom request bodies, use the [screen example](../screen.md#use-a-custom-request-and-propose-screen-actions).
The default output
limits are 1,200 tokens for routine and 2,400 for the other tiers.
The lowest explicit output cap across the run, connection and model wins.

Use `limits.timeoutMs` for a fresh time budget on each run.
With under 1000 ms left, the adapter cancels the run before sending another request.
Generation, decisions and retries share the remaining time. `timeoutMs`
caps each generation request and must be at least 1000 ms. The app resolves private tool context after
checking membership. The core handles JSON, streaming and checkpoint
delivery. The app selects its accepted HTTP format and maps application
errors. Supply `limits.tokenBudget` once per run to cover classification, retries, review
and any summary update.

## Use the handler with Hono

In an existing Hono Worker, copy [worker.mjs](../../../examples/typescript/worker.mjs)
beside your entry point. Install Core and `zod@^4.5.4` and configure the direct
binding above. Register this route after your authentication middleware.
The middleware must set `readStock` to a function scoped to the current
user and shop. Leave the request body unread for the handler.

```js
import { answerStock } from './worker.mjs';

app.post('/stock', (c) => answerStock(c.env, c.req.raw, c.get('readStock')));
```

Send a JSON POST with `{"message":"How many red bottles?"}` and read
`data.message` on success. The live route uses Workers AI. To check the
handler offline from the repository root after `npm ci`, run
`node --test sdk/typescript/core/test/worker.test.mjs`. The test supplies a fake
binding and checks that invalid call IDs prevent inventory reads.

## AI SDK with a binding

If your model supports Chat Completions and structured outputs, use the same binding for generation and decisions without an HTTP token.

```js
import { createAI } from 'agents/models/ai-sdk';
import { createAgent } from '@agent-inside/core/ai-sdk';

const gateway = createAI({
  binding: env.AI,
  id: env.GATEWAY_ID,
  skipCache: true,
  collectLog: false,
  requestTimeoutMs: 4000,
});
const agent = createAgent({ model: gateway(env.MODEL_ID), tools });
```

Use a qualified model ID for this client. To retain dedicated Jev decisions, pass
`decide: workersJev(env.AI, env.GATEWAY_ID)` alongside `model`.
Keep the direct binding for the Responses transport and its per-model settings.

## Alternative with HTTP credentials

This Worker uses its AI binding for [Jev](https://developers.cloudflare.com/ai/models/typesafe/jev-1.14.0/)
and the [Workers AI Chat Completions endpoint](https://developers.cloudflare.com/workers-ai/configuration/open-ai-compatibility/)
for answer generation. The AI SDK provider handles the wire format.
This path uses both a binding and HTTP credentials. [The restaurant app](#direct-binding)
uses the binding for both.

## Worker setup

For a published version, follow the [matching Core instructions](https://www.npmjs.com/package/@agent-inside/core).
For this checkout, run the following at the repository root.

```sh
npm ci
npm install --no-save @ai-sdk/openai-compatible@3.0.109
```

Add the binding to your Worker's `wrangler.toml`:

```toml
[ai]
binding = "AI"
```

Set `ACCOUNT_ID` and `GATEWAY_ID` in the Worker environment. Configure
`AI_TOKEN` as a Worker secret with Workers AI access. Enable Jev on the
gateway and choose three available tool-calling model IDs in
`ROUTINE_MODEL`, `REASONING_MODEL` and `ADVANCED_MODEL`.
For example, [Llama 3.3 70B](https://developers.cloudflare.com/workers-ai/models/llama-3.3-70b-instruct-fp8-fast/)
supports function calling.

## Application code

Call `ask` in an authenticated handler with your authorized tools, durable
storage and a trusted session. Keep the returned
`threadId` in that session after a successful turn.

```js
import { createAgent } from '@agent-inside/core/ai-sdk';
import { workersJev } from '@agent-inside/core/cloudflare';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';

export function ask(env, question, storage, session, tools) {
  const chat = createOpenAICompatible({
    name: 'workers-ai',
    baseURL: `https://api.cloudflare.com/client/v4/accounts/${env.ACCOUNT_ID}/ai/v1`,
    apiKey: env.AI_TOKEN,
  });
  const agent = createAgent({
    model: {
      routine: chat(env.ROUTINE_MODEL),
      reasoning: chat(env.REASONING_MODEL),
      advanced: chat(env.ADVANCED_MODEL),
    },
    decide: workersJev(env.AI, env.GATEWAY_ID),
    tools,
  }).threads(storage);
  const scope = [session.tenantId, session.userId];
  return agent.thread({ id: session.threadId, scope }).run(question);
}
```

The binding helper calls `typesafe/jev-1.14.0` and normalizes usage.
It disables gateway logs and caching for these decisions and sets a
1,800 ms request timeout. An unavailable classification selects reasoning.
An unavailable operation review blocks dispatch. The adapter uses charges
reported in the response. It never requests a gateway log. If any charge
is missing, `usage.cost` is `null`.

## Workers request deadlines

Use `agent.run(message, { limits: { timeoutMs: 100_000 } })` for a fresh
deadline on each run. Classification, generation and retries share the
remaining time. Workers `timeoutMs` caps each generation (minimum 1000 ms).
