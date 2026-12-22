# Models · TypeScript

Use a model that supports function calling for tools. The same model reviews proposed calls by default.

## Connect a model

Set `OPENAI_API_KEY` on the server. Install `@ai-sdk/openai@4` alongside `@agent-inside/core`. The example uses your existing `tables` tool.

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

## Use Chrome AI on device (experimental)

In a supported desktop Chrome browser, explain that the first use may download several GB.
Call `chromeAI()` from the confirmation button on HTTPS or localhost. Use the same tools with
the browser's [Prompt API](https://developer.chrome.com/docs/ai/prompt-api).

```ts
import { createAgent } from '@agent-inside/core'
import { chromeAI } from '@agent-inside/core/chrome'
import { tables } from './tools'

export async function start(signal?: AbortSignal) {
  const model = await chromeAI(signal)
  return createAgent({ model, tools: { tables } })
}
```

Handle setup errors in the app. There is no automatic cloud fallback. Generation and review
use separate, short-lived sessions with English and Japanese text. Chrome must support the
response schemas used by your tools. Files are unsupported. Token counts come from session
context usage, including instructions and schema. Unknown usage can stop a budgeted run.

Only inference stays local. Tools, storage and a separately configured reviewer can still
use the network. Never ship secrets to the browser. Enforce access and approvals on the
trusted host. Verify task success on your devices before enabling consequential operations.

## Choose a separate reviewer

To review proposed calls with Google, install `@ai-sdk/google@4` and set `GOOGLE_GENERATIVE_AI_API_KEY` alongside `OPENAI_API_KEY`. This example uses your `tables` tool.

```ts
import { createAgent } from '@agent-inside/core'
import { openai } from '@ai-sdk/openai'
import { google } from '@ai-sdk/google'

const model = openai('gpt-4.1')
const reviewer = google('gemini-2.5-flash')
const agent = createAgent({ model, reviewer, tools: { tables } })
```

Review shares the turn budget. The reviewer sees argument descriptions and, for multi-tool lookups, the names and fields of other authorized reads. Changes still require [human approval](../guides/approval.md).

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
