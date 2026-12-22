# Models and structured output · Python

Use a model that supports function calling for tools. The same model reviews proposed calls by default.

## Connect a model

This example reads `OPENAI_API_KEY` on the server. Running it makes a paid request.

`python -m pip install agent-inside==0.3.0 openai`

```python
import asyncio
from openai import AsyncOpenAI
from agent_inside import Agent
from agent_inside.providers import create_openai

async def main():
    async with AsyncOpenAI() as client:
        openai = create_openai(client)
        model = openai("gpt-4.1")
        agent = Agent(model)
        reply = await agent.run('Translate "dinner" into Japanese.')
        if reply.finish_reason == "completed":
            print(reply.text)

asyncio.run(main())
```

[`agent.run`](agent.md#async-run) and `thread.run` accept the same options for files and structured output. Use an async handler with an open client.

## Swap the connection

Keep the provider client open for the lifetime of the agent.

| Provider | Connection |
| --- | --- |
| OpenAI | `openai(id)` |
| Anthropic | [Compatibility endpoint](https://platform.claude.com/docs/en/api/openai-sdk) |
| Google | `google(id)` from `create_google(client)` |
| OpenRouter | `base_url="https://openrouter.ai/api/v1"` |
| Vercel | Use a configured Chat Completions client |
| Workers AI | [Workers AI account endpoint](https://developers.cloudflare.com/workers-ai/configuration/open-ai-compatibility/) |
| LiteLLM | `chat(acompletion, model=id)` |

`create_openai(client)` uses Chat Completions. For compatible endpoints, configure the client's base URL and API key first. For a standalone callable such as LiteLLM's `acompletion`, import `chat` from `agent_inside.providers`.

Feature coverage varies by model and endpoint. [Transport tests](../../test/providers.py) use the official SDKs with local responses.

## Supply app facts for one turn

Keep private services and permissions in `context`. To let the model see the current selection, pass just the public fields it needs.

```python
await agent.run("How many seats?", context=context, ephemeral={"venue": "West"})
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

```python
await agent.run("How many seats are in this photo?", files=[("image/jpeg", photo_bytes)])
```

## Send multiple files

Pass images, audio and documents together in order. Use pairs of MIME type and bytes.

```python
await agent.run("Compare the two recordings with the agenda.", files=[
    ("audio/wav", first), ("audio/mpeg", second), ("application/pdf", agenda)
])
```

Enforce file counts, sizes and allowed content in your app before calling the SDK. Check that the model and reviewer both support every format. The Chat Completions adapter sends images, WAV, MP3 and PDF. The Google adapter sends inline bytes. Provider limits still apply.

Generation and review receive the files on every inference in this turn. The thread stores dialogue and can contain details inferred from the files. It never stores the attachments themselves. Supply them again if needed. The JSON chat endpoint accepts text only.

## Request a typed reply

Use `output` to shape the final answer. A tool's output schema applies to the data returned by the service. For broad model support, require every field and forbid extras.

```python
from pydantic import BaseModel, ConfigDict

class Seats(BaseModel):
    model_config = ConfigDict(extra="forbid")
    count: int

answer = await agent.run("Count the seats at two tables of four.", output=Seats)
if answer.output is not None:
    print(answer.output.count)
```

You can combine `files` and `output`. Check for an interrupt before using the answer. Invalid answers get one answer-only retry within the remaining budget and are never saved. A valid shape cannot establish factual accuracy. Receipts come directly from the service without another generation.

## Choose a separate reviewer

Pass a second model as `reviewer` to check proposed calls. It shares the turn budget and can see argument descriptions. For multi-tool lookups it can also see the names and fields of other authorized reads. Changes still require [human approval](../concepts/approval.md). For Google, install `google-genai`.

```python
from google import genai
from agent_inside.providers import create_google

async with genai.Client().aio as client:
    google = create_google(client)
    agent = Agent(model=model, reviewer=google("gemini-2.5-flash"), tools=tools)
    answer = await agent.run("What would four guests cost?")
```

### Decision models

A dedicated decision model can review text. The agent supplies the questions and checks the answers. Keep the client context open while running the agent.

```python
agent = Agent(model=model, reviewer=google.decision_model("gemini-decision-2"), tools=tools)
```

Use `openai.decision_model(id)` for OpenAI-compatible Decisions endpoints, including Vercel AI Gateway. Use an async client to support cancellation. An incomplete or refused review stops the turn without switching models.

A text-only choice service cannot review attachments. With visible tools the SDK rejects files before generation. Either choose a reviewer that supports the formats or ask a question without tools. For custom connections implement `generate` and `review`. See [the model tests](../../test/model.py).
