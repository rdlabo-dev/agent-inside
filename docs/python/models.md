# Models · Python

Use a model that supports function calling for tools. The same model reviews proposed calls by default.

## Connect a model

Set `OPENAI_API_KEY` on the server. Install `openai` alongside `agent-inside`. Use an async handler and keep the client open while using the agent. The example uses your existing `tables` tool. Calling `ask` makes paid requests.

```python
from openai import AsyncOpenAI
from agent_inside import Agent
from agent_inside.providers import create_openai

async def ask(question):
    async with AsyncOpenAI() as client:
        model = create_openai(client)("gpt-4.1")
        agent = Agent(model, tools=[tables])
        return await agent.run(question)
```

<a id="send-an-image"></a>
<a id="send-multiple-files"></a>
<a id="request-a-typed-reply"></a>
<a id="supply-app-facts-for-one-turn"></a>

[Files and typed replies](inputs.md) · [Request context](../guides/context.md)

## Swap the connection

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
