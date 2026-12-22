# Connect a model

Start with one model. It also reviews proposed calls by default. Choose a model with function calling when using tools. The examples use `OPENAI_API_KEY` from your server environment and make a paid request. See [Get Started](README.md#ask-in-chat) for installation and a lookup you can add to either agent.

### TypeScript

```ts
import { openai } from '@ai-sdk/openai'
import { createAgent } from '@agent-inside/core'

const agent = createAgent({ model: openai('gpt-4.1') })
const reply = await agent.run('Translate "dinner" into Japanese.')
if (reply.finishReason === 'completed') console.log(reply.text)
```

### Python

```python
import asyncio
from openai import AsyncOpenAI
from agent_inside import Agent
from agent_inside.providers import create_openai

async def main():
    async with AsyncOpenAI() as client:
        openai = create_openai(client)
        agent = Agent(openai("gpt-4.1"))
        reply = await agent.run('Translate "dinner" into Japanese.')
        if reply.finish_reason == "completed":
            print(reply.text)

asyncio.run(main())
```

The following snippets replace the question above. Keep Python calls inside the async client block. You can use `thread.run` with the same options.

## Send an image

Supply JPEG bytes from your app. Choose a model that accepts images.

```ts
await agent.run('How many seats are in this photo?', {
  files: [{ mediaType: 'image/jpeg', data: photoBytes }],
})
```

```python
await agent.run("How many seats are in this photo?", files=[("image/jpeg", photo_bytes)])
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

```python
from pydantic import BaseModel, ConfigDict

class Seats(BaseModel):
    model_config = ConfigDict(extra="forbid")
    count: int

answer = await agent.run("Count the seats at two tables of four.", output=Seats)
if answer.output is not None:
    print(answer.output.count)
```

You can combine `files` and `output` in the same call. Check for an interrupt before using output. Receipts come from the service and never trigger another generation. An invalid typed answer gets one answer-only retry within the remaining budget. Invalid answers are never saved. Valid JSON can still state incorrect facts.

## Send multiple files

Pass images, audio and documents together in order. In TypeScript, use `File`, a typed `Blob`, or `{ mediaType, data: Uint8Array, filename? }`. Python accepts pairs of MIME type and bytes.

```ts
await agent.run('Compare the two recordings with the agenda.', {
  files: [firstRecording, secondRecording, agendaPdf],
})
```

```python
await agent.run("Compare the two recordings with the agenda.", files=[
    ("audio/wav", first), ("audio/mpeg", second), ("application/pdf", agenda)
])
```

Enforce file counts, sizes and allowed content in your app before calling the SDK. Check that the model and reviewer both support every format. The Python Chat Completions adapter sends images, WAV, MP3 and PDF. The Google adapter sends inline bytes. Provider limits still apply. With attachments, an AI SDK unsupported-feature warning stops the turn because the warning may refer to a missing file.

Generation and review receive the files on every inference in this turn. The thread stores dialogue and can contain details inferred from the files. It never stores the attachments themselves. Supply them again if needed. The JSON chat endpoint accepts text only.

## Swap the connection

TypeScript accepts AI SDK `LanguageModelV4` models. In Python, keep the provider client open for the lifetime of the agent.

| Provider | TypeScript model | Python connection |
| --- | --- | --- |
| OpenAI | `openai(id)` | `openai(id)` |
| Anthropic | `anthropic(id)` from `@ai-sdk/anthropic` | [Compatibility endpoint](https://platform.claude.com/docs/en/api/openai-sdk) |
| Google | `google(id)` from `@ai-sdk/google` | `google(id)` from `create_google(client)` |
| OpenRouter | [Playground provider](../playground) | `base_url="https://openrouter.ai/api/v1"` |
| Vercel | `gateway(id)` from `ai` | Use a configured Chat Completions client |
| Workers AI | `createOpenAI({baseURL, apiKey}).chat(id)` | [Workers AI account endpoint](https://developers.cloudflare.com/workers-ai/configuration/open-ai-compatibility/) |
| LiteLLM | Use a configured compatible endpoint | `chat(acompletion, model=id)` |

In TypeScript, `openai(id)` uses the Responses API. Use `openai.chat(id)` for Chat Completions endpoints. In Python, `create_openai(client)` uses Chat Completions. For compatible endpoints, configure the client's base URL and API key first. For a standalone callable such as LiteLLM's `acompletion`, import `chat` from `agent_inside.providers`.

Feature coverage varies by model and endpoint. [Transport tests](../test/providers.mjs) use the real OpenAI, Anthropic and Google TypeScript adapters with local responses. [Python tests](../test/providers.py) use local responses with the OpenAI and Google SDKs. No live credentials or model accuracy claims are involved.


## Supply app facts for one turn

Keep private services and permissions in `context`. To let the model see the current selection, pass just the public fields it needs.

```ts
await agent.run('How many seats?', { context, ephemeral: { venue: 'West' } })
```

```python
await agent.run("How many seats?", context=context, ephemeral={"venue": "West"})
```

| If you need to… | Supply |
| --- | --- |
| Give trusted rules to the model | `instructions`, such as `"Quote in JPY"` |
| Share data for this request | `ephemeral`, such as the venue above |
| Bring your own conversation to `agent.run()` | `prior`, ordered pairs such as `[["Dinner?", "How many guests?"]]` |

These three inputs share a 16 KiB serialized limit. Both generation and review can see them. The store does not copy the fields into history, but replies and proposals may repeat them. Threads and HTTP use their own history. Set `instructions` and `ephemeral` on the server’s `handle` call. The client body cannot set them.

## Choose a separate reviewer

With your existing `model` and `tools`, pass a second model as `reviewer`. Both models share the turn budget. The reviewer can see descriptions of supplied arguments and, for multi-tool lookups, names and field names of other authorized reads. Changes still require human approval. For Google, install `@ai-sdk/google` in TypeScript or `google-genai` in Python.

```ts
import { google } from '@ai-sdk/google'

const agent = createAgent({ model, reviewer: google('gemini-2.5-flash'), tools })
```

```python
from google import genai
from agent_inside.providers import create_google

async with genai.Client().aio as client:
    google = create_google(client)
    agent = Agent(model=model, reviewer=google("gemini-2.5-flash"), tools=tools)
    answer = await agent.run("What would four guests cost?")
```

For text reviews you can use a dedicated decision model. The agent supplies the questions and checks the answers. In Python, keep the client context open while running the agent.

```ts
import { google } from '@ai-sdk/google'

const agent = createAgent({ model, reviewer: google.decisionModel('gemini-decision-2'), tools })
```

```python
agent = Agent(model=model, reviewer=google.decision_model("gemini-decision-2"), tools=tools)
```

TypeScript accepts AI SDK v4 decision models that support choice questions and expose the original decision response, including OpenAI, Google and AI Gateway. Use a regular language model for Claude. Python also accepts `openai.decision_model(id)` for OpenAI-compatible Decisions endpoints, including Vercel AI Gateway. Use an async client to support cancellation. An incomplete or refused review stops the turn without switching models.

For an existing TypeScript connection you can also use these adapters.

| Import from | Pass as `reviewer` |
| --- | --- |
| `@agent-inside/core/openrouter` | `openRouterJev(client.decisions)` with the OpenRouter SDK v1 Decisions resource |
| `@agent-inside/core/vercel` | `vercelDecisions(gatewayKey)` |
| `@agent-inside/core/cloudflare` | `workersJev(env.AI, gatewayId)` |

With a Workers AI binding and a configured gateway, install `@ai-sdk/openai` for the Responses adapter. Import `workersProvider` from `@agent-inside/core/cloudflare` and pass `workersProvider(env.AI, gatewayId, 'gpt-4.1')` as `model`. This pairs OpenAI generation with Workers Jev review. An explicit `reviewer` overrides that choice.

Choice services cannot review attachments. When any tool is visible, the SDK rejects file input before generation with a text-only choice service. Questions with files without tools still work. Choose a reviewer that supports every supplied format instead. For custom connections implement the AI SDK's `doGenerate` method or Python's `generate` and `review` methods. See the [TypeScript](../test/providers.mjs) and [Python](../test/model.py) tests.
