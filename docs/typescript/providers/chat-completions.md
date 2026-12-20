# OpenAI-compatible Chat Completions

Use the [table lookup](../README.md#ask-about-a-table) with a server that supports
tool calls and JSON schema output. Install `@ai-sdk/openai-compatible@3.0.109`
in place of the OpenRouter package. Set the API root, key and model on the server.

```ts
import { createAgent } from '@agent-inside/core/ai-sdk';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import { tools } from './first.mjs';

const chat = createOpenAICompatible({
  name: 'restaurant',
  baseURL: process.env.MODEL_BASE_URL!,
  apiKey: process.env.MODEL_API_KEY!,
  supportsStructuredOutputs: true,
});
const agent = createAgent({ model: chat(process.env.MODEL_ID!), tools });
```

The provider sends structured decisions as JSON schema and uses `max_tokens`
for generation limits. It omits `parallel_tool_calls`. Check the
[request formats](../../../eval/README.md#compare-transports-offline) before switching endpoints.

For separate generation and review models, use
`createAgent({ model: chat('gen'), decide: chat('judge'), tools })` to keep
both models on the configured endpoint. A bare model ID is resolved by the
AI SDK and does not inherit `chat`’s base URL or credentials. Routing and
review can include the question, conversation and tool results. Choose a
[decision model](README.md#separate-generation-and-decisions) authorized
to receive that data.
