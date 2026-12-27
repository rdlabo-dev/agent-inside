# Model providers (TypeScript)

In `createAgent()`, set `model` to the language model returned by the provider. You can use the same provider factories to create a [router and three models](typescript-models.md#route-questions-by-difficulty).

## Switch providers

Replace `id` with the model ID used by your provider.

| Provider | How to connect |
| --- | --- |
| OpenAI | `openai(id)` from `@ai-sdk/openai` |
| Anthropic | `anthropic(id)` from `@ai-sdk/anthropic` |
| Google | `google(id)` from `@ai-sdk/google` |
| OpenRouter | [`createOpenRouter({ apiKey })(id)`](../../playground/run.js) from `@openrouter/ai-sdk-provider` |
| Vercel | `gateway(id)` from `ai` |
| Workers AI binding | `workersProvider(env.AI, gatewayId, id)` from `@agent-inside/core/cloudflare` |
| Workers AI compatible endpoint | `createOpenAI({ baseURL, apiKey }).chat(id)` from `@ai-sdk/openai` |
| LiteLLM | Point `createOpenAI({ baseURL, apiKey }).chat(id)` at the compatible endpoint |

`openai(id)` uses the Responses API. Use `openai.chat(id)` for Chat Completions endpoints.

The Workers AI binding adapter uses the Responses API through a configured gateway. Install `@ai-sdk/openai`, supply your Workers AI binding and gateway ID, and use an OpenAI model ID such as `gpt-4.1`.

### Check endpoint capabilities

Verify support for tool calls, file formats, usage reporting and typed replies on each endpoint. A dedicated router needs only text generation to return a tier and confidence as JSON. The [transport tests](../../test/providers.mjs) use official SDKs with local responses.
