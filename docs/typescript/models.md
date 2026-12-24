# Models · TypeScript

Use a model that supports function calling for tools. The same model reviews proposed calls by default.

## Connect a model

Set `OPENAI_API_KEY` on the server. Install `@ai-sdk/openai` alongside `@agent-inside/core`. The example uses your existing `tables` tool.

```ts
import { openai } from '@ai-sdk/openai'
import { createAgent } from '@agent-inside/core'

const model = openai('gpt-4.1')
const agent = createAgent({ model, tools: { tables } })
```

<a id="send-an-image"></a>
<a id="send-multiple-files"></a>
<a id="request-a-typed-reply"></a>
<a id="supply-app-facts-for-one-turn"></a>

[Files and typed replies](inputs.md) · [Request context](../guides/context.md)

## Route questions by difficulty

A single model answers every question without a classification call. To reserve a more capable model for harder questions, pass all three models together.

```ts
import { memoryStorage } from '@agent-inside/core'

const storage = memoryStorage()
const agent = createAgent({
  model: {
    routine: openai('gpt-4.1-nano'),
    reasoning: openai('gpt-4.1-mini'),
    advanced: openai('gpt-4.1'),
  },
})
const result = await agent.run('Plan three dinners for six guests on a $300 budget.', { storage })
```

| Tier | Example request |
| --- | --- |
| `routine` | “What time does the restaurant open?” |
| `reasoning` | “Which menu costs less for six people after service charges?” |
| `advanced` | “Plan three dinners for six guests on a $300 budget, accounting for allergies and opening hours.” |

At the start of each question, `routine` makes one extra call to classify the question text. This adds latency and counts toward the token budget. The classifier sees no tools, files, prior messages or app instructions. It may miss complexity that depends on those details. An invalid classification or a `routine` prediction below 80% confidence selects `reasoning`.

The selected model proposes calls and writes the reply. A successful lookup keeps the same model. When a proposal needs correction, the next attempt moves up one tier, stopping at `advanced`. Approving or rejecting a pending change skips classification.

By default, `routine` handles history compression and supplies the reviewer. An explicit `reviewer` stays fixed across tiers.

## Swap the connection

Use an AI SDK `LanguageModelV4` model.

| Provider | Connection |
| --- | --- |
| OpenAI | `openai(id)` |
| Anthropic | `anthropic(id)` from `@ai-sdk/anthropic` |
| Google | `google(id)` from `@ai-sdk/google` |
| OpenRouter | [Playground provider](../../playground) |
| Vercel | `gateway(id)` from `ai` |
| Workers AI | `createOpenAI({baseURL, apiKey}).chat(id)` |
| LiteLLM | Use a configured compatible endpoint |

`openai(id)` uses the Responses API. Use `openai.chat(id)` for Chat Completions endpoints.

Feature coverage varies by model and endpoint. [Transport tests](../../test/providers.mjs) use the official SDKs with local responses.

## Choose a separate reviewer

To review proposed calls with Google, install `@ai-sdk/google` and set `GOOGLE_GENERATIVE_AI_API_KEY` alongside `OPENAI_API_KEY`. This example uses your `tables` tool.

```ts
import { createAgent } from '@agent-inside/core'
import { openai } from '@ai-sdk/openai'
import { google } from '@ai-sdk/google'

const model = openai('gpt-4.1')
const reviewer = google('gemini-2.5-flash')
const agent = createAgent({ model, reviewer, tools: { tables } })
```

Review shares the turn budget. The reviewer sees argument descriptions and, for multi-tool lookups, the names and fields of other authorized reads. By default, changes still require [human approval](../guides/approval.md).

### Decision models

For text reviews, replace the `reviewer` assignment above with `const reviewer = google.decisionModel('gemini-decision-2')`. The agent supplies the questions and checks the answers.

TypeScript accepts AI SDK v4 decision models that support choice questions and expose the original decision response, including OpenAI, Google and AI Gateway. Use a regular language model for Claude. An incomplete or refused review stops the turn without switching models.

For an existing TypeScript connection you can also use these adapters.

| Import from | Pass as `reviewer` |
| --- | --- |
| `@agent-inside/core/openrouter` | `openRouterJev(client.decisions)` with the OpenRouter SDK v1 Decisions resource |
| `@agent-inside/core/vercel` | `vercelDecisions(gatewayKey)` |
| `@agent-inside/core/cloudflare` | `workersJev(env.AI, gatewayId)` |

With a Workers AI binding and a configured gateway, install `@ai-sdk/openai` for the Responses adapter. Import `workersProvider` from `@agent-inside/core/cloudflare` and pass `workersProvider(env.AI, gatewayId, 'gpt-4.1')` as `model`. This pairs OpenAI generation with Workers Jev review. An explicit `reviewer` overrides that choice.

A text-only choice service cannot review attachments. With visible tools the SDK rejects files before generation. Either choose a reviewer that supports the formats or ask a question without tools. For custom connections implement the AI SDK’s `doGenerate` method.

### Custom decision providers

A `DecisionProvider` receives an input object and an optional `AbortSignal`. Return a promise containing the decision.

| Field | Type | Direction | Meaning |
| --- | --- | --- | --- |
| `instructions` | string | Input | Review instructions. |
| `messages` | LanguageModelV4Prompt | Input | Conversation to review. |
| `criteria` | Record of strings | Input | Allowed choices and their criteria. |
| `choice` | string or `null` | Output | Selected key or an inconclusive result. |
| `tokens` | number | Optional output | Total usage for this review. |
