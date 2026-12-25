# Model providers (TypeScript)

In `createAgent()`, set `model` to the language model returned by the provider. Optionally pass a review model or function as `reviewer`. See the Core reference for [model types and reviewer selection order](typescript-models.md).

## Switch providers

Replace `id` with the model ID used by your provider.

| Provider | How to connect |
| --- | --- |
| OpenAI | `openai(id)` from `@ai-sdk/openai` |
| Anthropic | `anthropic(id)` from `@ai-sdk/anthropic` |
| Google | `google(id)` from `@ai-sdk/google` |
| OpenRouter | [`createOpenRouter({ apiKey })(id)`](../../playground/run.js) from `@openrouter/ai-sdk-provider` |
| Vercel | `gateway(id)` from `ai` |
| Workers AI | `createOpenAI({ baseURL, apiKey }).chat(id)` from `@ai-sdk/openai` |
| LiteLLM | Point `createOpenAI({ baseURL, apiKey }).chat(id)` at the compatible endpoint |

`openai(id)` uses the Responses API. Use `openai.chat(id)` for Chat Completions endpoints.

### Check endpoint capabilities

Verify support for tool calls, file formats and typed replies on your endpoint. The [transport tests](../../test/providers.mjs) use official SDKs with local responses.

## Decision endpoint support

TypeScript supports AI SDK v4 decision models that handle multiple-choice questions and expose the raw decision, including OpenAI, Google and AI Gateway. Use a regular language model for Claude.

You can also pass these adapters for existing decision services as `reviewer`.

| Import from | Value of `reviewer` |
| --- | --- |
| `@agent-inside/core/openrouter` | `openRouterJev(client.decisions)` with the OpenRouter SDK v1 Decisions resource |
| `@agent-inside/core/vercel` | `vercelDecisions(gatewayKey)` |
| `@agent-inside/core/cloudflare` | `workersJev(env.AI, gatewayId)` |

The Workers AI Responses adapter requires a Workers AI binding, a configured gateway and `@ai-sdk/openai`. Import `workersProvider` from `@agent-inside/core/cloudflare` and pass `workersProvider(env.AI, gatewayId, 'gpt-4.1')` as `model`. OpenAI handles generation and Workers Jev handles review.

## Custom decision providers

A [`DecisionProvider`](@agent-inside.core.md#decisionprovider) function accepts an input object and an optional `AbortSignal` and returns a promise that resolves to the decision.

| Field | Type | Direction | Meaning |
| --- | --- | --- | --- |
| `instructions` | string | Input | Review instructions. |
| `messages` | LanguageModelV4Prompt | Input | Conversation to review. |
| `criteria` | Record of strings | Input | Allowed choices and their criteria. |
| `choice` | string or `null` | Output | Selected key or an inconclusive result. |
| `tokens` | number | Optional output | Total usage for this review. |
