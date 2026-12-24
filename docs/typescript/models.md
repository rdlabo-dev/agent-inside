# Models · TypeScript

The model reads a question, proposes tool calls and writes a reply. The reviewer checks proposals before your app runs them. Start with one model for both roles. Choose a model that supports function calling when you use tools.

## Connect a model

Set `OPENAI_API_KEY` on the server. Install `@ai-sdk/openai` alongside `@agent-inside/core`. The example uses the [`tables` lookup from the agent guide](agent.md#ask-about-available-tables).

```ts
import { openai } from '@ai-sdk/openai'
import { createAgent } from '@agent-inside/core'

const model = openai('gpt-4.1')
const agent = createAgent({ model, tools: { tables } })
```

### Verify a tool call

Run the lookup with the connection above. This makes paid requests. With the sample data, the reply should include 19:00 and 20:00. To verify that the agent called `tables`, look for its `read` event in the [turn log](../guides/context.md#observing-calls).

```ts
const result = await agent.run('Which times are available for four tonight?')
if (result.status === 'completed') console.log(result.output)
```

<a id="send-an-image"></a>
<a id="send-multiple-files"></a>
<a id="request-a-typed-reply"></a>
<a id="supply-app-facts-for-one-turn"></a>

[Files and typed replies](inputs.md) · [Request context](../guides/context.md)

## Swap the connection

Keep the same tool and question when switching providers. Check that the new connection can call `tables` and return the same available times.

Use an AI SDK `LanguageModelV4` model. For a custom language model, implement the AI SDK’s `doGenerate` method.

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

### Check endpoint support

Feature coverage varies by model and endpoint. [Transport tests](../../test/providers.mjs) use the official SDKs with local responses.

## Choose a separate reviewer

Set `reviewer` when you want a second model to check proposed calls. Review shares the turn budget. The reviewer sees argument descriptions and, for multi-tool lookups, the names and fields of other authorized reads. A successful review cannot supply a guest’s [approval](approval.md).

### Use a second language model

To review proposed calls with Google, install `@ai-sdk/google` and set `GOOGLE_GENERATIVE_AI_API_KEY` alongside `OPENAI_API_KEY`. This example uses your `tables` tool.

```ts
import { createAgent } from '@agent-inside/core'
import { openai } from '@ai-sdk/openai'
import { google } from '@ai-sdk/google'

const model = openai('gpt-4.1')
const reviewer = google('gemini-2.5-flash')
const agent = createAgent({ model, reviewer, tools: { tables } })
```

## Decision models

A decision model chooses among supplied answers to a review question. Pass it as `reviewer` and keep the language model for generating replies.

For text reviews, replace the `reviewer` assignment above with `const reviewer = google.decisionModel('gemini-decision-2')`. The agent supplies the questions and checks the answers.

TypeScript accepts AI SDK v4 decision models that support choice questions and expose the original decision response, including OpenAI, Google and AI Gateway. Use a regular language model for Claude. An incomplete or refused review stops the turn without switching models.

### Connect a decision service

For an existing TypeScript connection you can also use these adapters.

| Import from | Pass as `reviewer` |
| --- | --- |
| `@agent-inside/core/openrouter` | `openRouterJev(client.decisions)` with the OpenRouter SDK v1 Decisions resource |
| `@agent-inside/core/vercel` | `vercelDecisions(gatewayKey)` |
| `@agent-inside/core/cloudflare` | `workersJev(env.AI, gatewayId)` |

With a Workers AI binding and a configured gateway, install `@ai-sdk/openai` for the Responses adapter. Import `workersProvider` from `@agent-inside/core/cloudflare` and pass `workersProvider(env.AI, gatewayId, 'gpt-4.1')` as `model`. This pairs OpenAI generation with Workers Jev review. An explicit `reviewer` overrides that choice.

A text-only choice service cannot review attachments. With visible tools the SDK rejects files before generation. Either choose a reviewer that supports the formats or ask a question without tools.

## Custom decision providers

A `DecisionProvider` receives an input object and an optional `AbortSignal`. Return a promise containing the decision.

| Field | Type | Direction | Meaning |
| --- | --- | --- | --- |
| `instructions` | string | Input | Review instructions. |
| `messages` | LanguageModelV4Prompt | Input | Conversation to review. |
| `criteria` | Record of strings | Input | Allowed choices and their criteria. |
| `choice` | string or `null` | Output | Selected key or an inconclusive result. |
| `tokens` | number | Optional output | Total usage for this review. |
