# Models and structured output · TypeScript

Use a model that supports function calling for tools. The same model reviews proposed calls by default.

## Connect a model

This example reads `OPENAI_API_KEY` on the server. Running it makes a paid request.

`npm install @agent-inside/core@0.3.0 @ai-sdk/openai@4`

```ts
import { openai } from '@ai-sdk/openai'
import { createAgent } from '@agent-inside/core'

const model = openai('gpt-4.1')
const agent = createAgent({ model })
const reply = await agent.run('Translate "dinner" into Japanese.')
if (reply.finishReason === 'completed') console.log(reply.text)
```

[`agent.run`](agent.md#async-run) and `thread.run` accept the same options for files and structured output.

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

## Supply app facts for one turn

Keep private services and permissions in `context`. To let the model see the current selection, pass just the public fields it needs.

```ts
await agent.run('How many seats?', { context, ephemeral: { venue: 'West' } })
```

| If you need to… | Supply |
| --- | --- |
| Give trusted rules to the model | `instructions`, such as `"Quote in JPY"` |
| Share data for this request | `ephemeral`, such as the current venue |
| Bring your own conversation to `agent.run()` | `prior`, ordered pairs such as `[["Dinner?", "How many guests?"]]` |

Generation and review can both see these fields. The store omits the fields themselves, but replies and proposals may repeat their contents. Threads and HTTP manage their own history. Only the server can pass `instructions` and `ephemeral` to `handle`.

| Limit | Size |
| --- | --- |
| Screen data and prior conversation combined | 16 KiB |
| Serialized guidance including instructions | 64 KiB |
| Full request including tool definitions, before attachments | 64 KiB |

## Send an image

Supply JPEG bytes from your app. Choose a model that accepts images.

```ts
await agent.run('How many seats are in this photo?', {
  files: [{ mediaType: 'image/jpeg', data: photoBytes }],
})
```

## Send multiple files

Pass images, audio and documents together in order. Use `File`, a typed `Blob`, or `{ mediaType, data: Uint8Array, filename? }`.

```ts
await agent.run('Compare the two recordings with the agenda.', {
  files: [firstRecording, secondRecording, agendaPdf],
})
```

Enforce file counts, sizes and allowed content in your app before calling the SDK. Check that the model and reviewer both support every format. With attachments, an AI SDK unsupported-feature warning stops the turn because the warning may refer to a missing file.

Generation and review receive the files on every inference in this turn. The thread stores dialogue and can contain details inferred from the files. It never stores the attachments themselves. Supply them again if needed. The JSON chat endpoint accepts text only.

## Request a typed reply

Install Zod for this example with `npm install zod@^4.5.4`.

Use `output` to shape the final answer. A tool's output schema applies to the data returned by the service. For broad model support, require every field and forbid extras.

```ts
import { z } from 'zod'

const answer = await agent.run('Count the seats at two tables of four.', {
  output: z.strictObject({ count: z.int() }),
})
if (answer.output) console.log(answer.output.count)
```

You can combine `files` and `output`. Check for an interrupt before using the answer. Invalid answers get one answer-only retry within the remaining budget and are never saved. A valid shape cannot establish factual accuracy. Receipts come directly from the service without another generation.

## Choose a separate reviewer

Pass a second model as `reviewer` to check proposed calls. It shares the turn budget and can see argument descriptions. For multi-tool lookups it can also see the names and fields of other authorized reads. Changes still require [human approval](../concepts/approval.md). For Google, install `@ai-sdk/google`.

```ts
import { google } from '@ai-sdk/google'

const agent = createAgent({ model, reviewer: google('gemini-2.5-flash'), tools })
```

### Decision models

A dedicated decision model can review text. The agent supplies the questions and checks the answers.

```ts
import { google } from '@ai-sdk/google'

const agent = createAgent({ model, reviewer: google.decisionModel('gemini-decision-2'), tools })
```

TypeScript accepts AI SDK v4 decision models that support choice questions and expose the original decision response, including OpenAI, Google and AI Gateway. Use a regular language model for Claude. An incomplete or refused review stops the turn without switching models.

For an existing TypeScript connection you can also use these adapters.

| Import from | Pass as `reviewer` |
| --- | --- |
| `@agent-inside/core/openrouter` | `openRouterJev(client.decisions)` with the OpenRouter SDK v1 Decisions resource |
| `@agent-inside/core/vercel` | `vercelDecisions(gatewayKey)` |
| `@agent-inside/core/cloudflare` | `workersJev(env.AI, gatewayId)` |

With a Workers AI binding and a configured gateway, install `@ai-sdk/openai` for the Responses adapter. Import `workersProvider` from `@agent-inside/core/cloudflare` and pass `workersProvider(env.AI, gatewayId, 'gpt-4.1')` as `model`. This pairs OpenAI generation with Workers Jev review. An explicit `reviewer` overrides that choice.

A text-only choice service cannot review attachments. With visible tools the SDK rejects files before generation. Either choose a reviewer that supports the formats or ask a question without tools. For custom connections implement the AI SDK’s `doGenerate` method.
