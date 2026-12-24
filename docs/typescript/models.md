# Models · TypeScript

The model reads a question, proposes tool calls and writes a reply. The reviewer checks proposals before your app runs them. Start with one model for both roles. Choose a model that supports function calling when you use tools.

## Connect a model

The `@ai-sdk/openai` provider uses `OPENAI_API_KEY` on the server. Ask the model to extract a party size from a sentence. The app passes the guest’s scoped `storage` to keep the conversation. This check needs no tools. Hosted calls may incur charges.

```ts
import { createAgent } from '@agent-inside/core'
import { openai } from '@ai-sdk/openai'

const model = openai('gpt-4.1')
const agent = createAgent({ model })
const result = await agent.run('A guest asks for a table for four. Reply with the number of guests in digits.', { storage })
if (result.status === 'completed') console.log(result.output)
```

### Verify the connection

Expect `4` in the reply. `openai` selects the model by ID. When tools are available, the same model reviews proposed calls by default.

<a id="send-an-image"></a>
<a id="send-multiple-files"></a>
<a id="request-a-typed-reply"></a>
<a id="supply-app-facts-for-one-turn"></a>

[Files and typed replies](inputs.md) · [Request context](../guides/context.md)

## Swap the connection

Change the connection, then repeat the same check. This lets you compare providers without changing your tools.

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

Check tool calls, supported file formats and typed replies on your chosen endpoint. [Transport tests](../../test/providers.mjs) use the official SDKs with local responses.

## Choose a separate reviewer

Set `reviewer` when you want a second model to check proposed calls. Review shares the turn budget. The reviewer sees argument descriptions and, for multi-tool lookups, the names and fields of other authorized reads. A successful review cannot supply a guest’s [approval](approval.md).

### Use a second language model

The app supplies a `tables` lookup that returns 19:00 and 20:00 for four guests. The Google reviewer uses `@ai-sdk/google` and `GOOGLE_GENERATIVE_AI_API_KEY`.

```ts
import { createAgent } from '@agent-inside/core'
import { openai } from '@ai-sdk/openai'
import { google } from '@ai-sdk/google'

const model = openai('gpt-4.1')
const reviewer = google('gemini-2.5-flash')
const agent = createAgent({ model, reviewer, tools: { tables } })
const result = await agent.run('Which times are available for four tonight?', { storage })
if (result.status === 'completed') console.log(result.output)
```

The model proposes a lookup for four. If the reviewer accepts it, the tool supplies both times for the reply.

## Decision models

A decision model chooses among supplied answers to a review question. Pass it as `reviewer` and keep the language model for generating replies.

For text reviews, use `const reviewer = google.decisionModel('gemini-decision-2')`. The agent supplies the questions and checks the answers.

TypeScript accepts AI SDK v4 decision models that support choice questions and expose the original decision response, including OpenAI, Google and AI Gateway. Use a regular language model for Claude. An incomplete or refused review stops the turn without switching models.

### Connect a decision service

For an existing TypeScript connection you can also use these adapters.

| Import from | Pass as `reviewer` |
| --- | --- |
| `@agent-inside/core/openrouter` | `openRouterJev(client.decisions)` with the OpenRouter SDK v1 Decisions resource |
| `@agent-inside/core/vercel` | `vercelDecisions(gatewayKey)` |
| `@agent-inside/core/cloudflare` | `workersJev(env.AI, gatewayId)` |

The Workers AI Responses adapter uses a Workers AI binding, a configured gateway and `@ai-sdk/openai`. Import `workersProvider` from `@agent-inside/core/cloudflare` and pass `workersProvider(env.AI, gatewayId, 'gpt-4.1')` as `model`. This pairs OpenAI generation with Workers Jev review. An explicit `reviewer` overrides that choice.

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
