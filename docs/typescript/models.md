# Connect a model

Start with one model. It also reviews proposed calls by default. Choose a model with function calling when using tools. The examples use `OPENAI_API_KEY` from your server environment and make a paid request. See [Get Started](README.md#ask-in-chat) for installation and a lookup you can add to the agent.

```ts
import { openai } from '@ai-sdk/openai'
import { createAgent } from '@agent-inside/core'

const agent = createAgent({ model: openai('gpt-4.1') })
const reply = await agent.run('Translate "dinner" into Japanese.')
if (reply.finishReason === 'completed') console.log(reply.text)
```

The following snippets replace the question above. You can use `thread.run` with the same options.

## Send an image

Supply JPEG bytes from your app. Choose a model that accepts images.

```ts
await agent.run('How many seats are in this photo?', {
  files: [{ mediaType: 'image/jpeg', data: photoBytes }],
})
```

## Request a typed reply

Use `output` for the final model reply. The tool's result schema describes service data. For wide compatibility, use an object with required fields and no extra properties.

```ts
import { z } from 'zod'

const answer = await agent.run('Count the seats at two tables of four.', {
  output: z.strictObject({ count: z.int() }),
})
if (answer.output) console.log(answer.output.count)
```

You can combine `files` and `output` in the same call. Check for an interrupt before using output. Receipts come from the service and never trigger another generation. An invalid typed answer gets one answer-only retry within the remaining budget. Invalid answers are never saved. Valid JSON can still state incorrect facts.

## Send multiple files

Pass images, audio and documents together in order. Use `File`, a typed `Blob`, or `{ mediaType, data: Uint8Array, filename? }`.

```ts
await agent.run('Compare the two recordings with the agenda.', {
  files: [firstRecording, secondRecording, agendaPdf],
})
```

Enforce file counts, sizes and allowed content in your app before calling the SDK. Check that the model and reviewer both support every format. With attachments, an AI SDK unsupported-feature warning stops the turn because the warning may refer to a missing file.

Generation and review receive the files on every inference in this turn. The thread stores dialogue and can contain details inferred from the files. It never stores the attachments themselves. Supply them again if needed. The JSON chat endpoint accepts text only.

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
| Share data for this request | `ephemeral`, such as the venue above |
| Bring your own conversation to `agent.run()` | `prior`, ordered pairs such as `[["Dinner?", "How many guests?"]]` |

The serialized guidance, including `instructions`, must fit within 64 KiB. The screen data and prior conversation together are limited to 16 KiB. The full model request, including tool definitions, must also fit within 64 KiB before attachments. Both generation and review can see them. The store does not copy the fields into history, but replies and proposals may repeat them. Threads and HTTP use their own history. Set `instructions` and `ephemeral` on the server’s `handle` call. The client body cannot set them.

## Choose a separate reviewer

With your existing `model` and `tools`, pass a second model as `reviewer`. Both models share the turn budget. The reviewer can see descriptions of supplied arguments and, for multi-tool lookups, names and field names of other authorized reads. Changes still require human approval. For Google, install `@ai-sdk/google`.

```ts
import { google } from '@ai-sdk/google'

const agent = createAgent({ model, reviewer: google('gemini-2.5-flash'), tools })
```

For text reviews you can use a dedicated decision model. The agent supplies the questions and checks the answers.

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

Choice services cannot review attachments. When any tool is visible, the SDK rejects file input before generation with a text-only choice service. Questions with files without tools still work. Choose a reviewer that supports every supplied format instead. For custom connections implement the AI SDK’s `doGenerate` method.
