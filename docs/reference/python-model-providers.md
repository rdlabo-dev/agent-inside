# Model providers (Python)

Pass the model returned by your provider to `Agent`. You can use the same provider factories to create a [router and three models](python-models.md#route-questions-by-difficulty).

## Create a provider

The provider helpers live in `agent_inside.providers`.

| Call | Required input | Return value |
| --- | --- | --- |
| `create_openai(client)` | Async OpenAI client | A factory that takes a model ID and returns a chat adapter. |
| `create_google(client)` | Async Google client | A factory that takes a model ID and returns a chat adapter. |
| `chat(create, model=...)` | Chat Completions callable and model ID | Chat adapter. |

## Switch providers

Replace `id` with the model ID used by your provider.

| Provider | How to connect |
| --- | --- |
| OpenAI | `create_openai(client)(id)` |
| Anthropic | [Compatible endpoint](https://platform.claude.com/docs/en/api/openai-sdk) |
| Google | `create_google(gemini)(id)` |
| OpenRouter | `base_url="https://openrouter.ai/api/v1"` |
| Vercel | A configured Chat Completions client |
| Workers AI | [Account-specific Workers AI endpoint](https://developers.cloudflare.com/workers-ai/configuration/open-ai-compatibility/) |
| LiteLLM | `chat(acompletion, model=id)` |

The `create_openai(client)` function uses Chat Completions. For compatible endpoints, configure the client’s base URL and API key first.

To connect the same adapter to another Chat Completions service, pass the API root URL when creating the client.

```python
import os
from openai import AsyncOpenAI
from agent_inside.providers import create_openai

client = AsyncOpenAI(base_url=os.environ["CHAT_BASE_URL"], api_key=os.environ["CHAT_API_KEY"])
model = create_openai(client)(os.environ["CHAT_MODEL"])
```

Close the client when you finish using it.

### Check endpoint capabilities

Verify function calls, file formats, usage reporting and cancellation for each endpoint. Typed replies also require JSON Schema support. A dedicated router needs only text generation to return a tier and confidence as JSON.

The [transport tests](../../test/providers.py) use official SDKs with local responses.

## Custom providers

### Try a provider without an API key

This example answers one fixed question locally.

```python
import asyncio
from agent_inside import Agent

class Hours:
    async def generate(self, question, *, tools, system, history, output=None, files=()):
        if question != "When do you close?" or tools or output or files:
            return None, 0
        return {"text": "We close at 8 PM."}, 0

answer = asyncio.run(Agent(Hours()).run("When do you close?"))
assert answer.status == "completed" and answer.output == "We close at 8 PM."
```

### Implement `generate`

For a custom provider, both `Agent.run()` and `Agent.stream()` call `generate`. With `stream()`, you can follow progress and await the final reply. The agent ignores any `generate_stream` method on a custom provider. To stream draft text, use one of the [built-in adapters](#create-a-provider) with a streaming endpoint.

| Argument | Meaning |
| --- | --- |
| `question` | Current user message or the text to process for an internal request. |
| `system` | Instructions for this call. |
| `history` | Ordered conversation and tool results. |
| `files` | Optional [attachments](../python/agent.md#attach-images-and-pdfs). |
| `tools` | Each available tool has a `description` and `inputSchema`. Only reads include `outputSchema`. |
| `output` | Optional reply schema. |

Dialogue entries can include `previousReads`, a list of earlier `call` and `result` pairs. Keep them with the original question and separate from current evidence.

Forward the supplied instructions, question, history and files. Advertise only the supplied tools. Keep private app data out of model requests.

Return a pair containing the response and the total tokens used for the call. Use `None` for unknown usage.

| Response | Example |
| --- | --- |
| Text | `{"text": "We close at 8 PM."}` |
| Tool proposal | `{"calls": [{"name": "tables", "args": {"guests": 4}}]}` |
| Classification | `{"text": '{"tier":"routine","confidence":0.9}'}` |

For a typed reply, put JSON matching the `output` schema in `text`. For classification, follow the instructions in `system` and return the tier and confidence in `text`.

Read `result.usage` for the reported token breakdown. A budgeted turn cannot make another model call if usage is unavailable. Let task cancellation propagate through your async client. See [scripted provider cases](../../test/model.py).
