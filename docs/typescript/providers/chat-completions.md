# OpenAI-compatible Chat Completions

Use the [table lookup](../README.md#ask-about-a-table) with a server that supports
tool calls and JSON schema output. Install `@ai-sdk/openai-compatible@3.0.109`
in place of the OpenRouter package. Set the API root, key and model on the server.

```ts
import { createAgent } from '@agent-inside/core/ai-sdk';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';

const chat = createOpenAICompatible({
  name: 'inventory',
  baseURL: process.env.MODEL_BASE_URL!,
  apiKey: process.env.MODEL_API_KEY!,
  supportsStructuredOutputs: true,
});
const agent = createAgent({ model: chat(process.env.MODEL_ID!), tools });
```

The provider sends structured decisions as JSON schema and uses `max_tokens`
for generation limits. It omits `parallel_tool_calls`. Check the
[request formats](../../../eval/README.md#compare-transports-offline) before switching endpoints.
To use a separate reviewer, [pass a decision model](README.md#separate-generation-and-decisions).
