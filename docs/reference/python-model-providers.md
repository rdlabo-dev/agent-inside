# Model providers (Python)

In `Agent`, pass the model returned by your provider as `model`. Optionally pass a separate review object as `reviewer`. See the Core reference for [model requirements and reviewer selection order](python-models.md).

## Create a provider

The provider helpers live in `agent_inside.providers`.

| Call | Required input | Return value |
| --- | --- | --- |
| `create_openai(client)` | Async OpenAI client | Provider with chat and `decision_model(model)`. |
| `create_google(client)` | Async Google client | Provider with chat and `decision_model(model)`. |
| `chat(create, model=...)` | Chat Completions callable and model ID | Chat adapter. |
| `decision(resource, model=...)` | Decisions resource and model ID | Choice reviewer. |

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

Verify function calls and review responses on your endpoint. Typed replies also require JSON Schema support. Check file formats, usage reporting and cancellation for each endpoint. Chat compatibility does not guarantee a Decisions endpoint.

The [transport tests](../../test/providers.py) use official SDKs with local responses.

## Decision endpoint support

Use `create_openai(client).decision_model(id)` for OpenAI-compatible Decisions endpoints, including Vercel AI Gateway. Use an async client to support cancellation.

## Custom providers

### Try a provider without an API key

This offline example works without a provider account. It answers one fixed question and declines all proposal reviews.

```python
from agent_inside import Agent, memory_storage

class Hours:
    async def generate(self, question, *, tools, system, history, output=None, files=()):
        if question != "When do you close?" or tools or output or files:
            return None, 0
        return {"text": "We close at 8 PM."}, 0

    async def review(self, question, proposal, *, system, history, description, files=()):
        return None, 0

storage = memory_storage()
answer = await Agent(Hours()).run("When do you close?", storage=storage)
assert answer.status == "completed" and answer.output == "We close at 8 PM."
```

### Implement `generate` and `review`

| Argument | Used by | Meaning |
| --- | --- | --- |
| `question` | Both | Current user message. |
| `system` | Both | Instructions for this call. |
| `history` | Both | Ordered conversation and tool results. |
| `files` | Both, optional | [Attachments](../python/agent.md#attach-images-and-pdfs), empty by default. |
| `tools` | `generate` | Each available tool has a `description` and `inputSchema`. Only reads include `outputSchema`. |
| `output` | `generate`, optional | Requested reply schema, absent for ordinary text. |
| `proposal` | `review` | Candidate to evaluate. |
| `description` | `review` | Description supplied for review. |
| `brief`, `verdict_request` | Extended review | Additional context and verdict instructions when supported. |

Dialogue entries can include `previousReads`, a list of earlier `call` and `result` pairs. Keep them with the original question and separate from current evidence.

When connecting to a real provider, forward the system instructions, question, history and [files](../python/agent.md#attach-images-and-pdfs) on each applicable call. Keep private app data out of model requests.

| Method | Return value |
| --- | --- |
| `generate` | `{"text": "..."}` or `{"calls": [{"name": "tables", "args": {"guests": 4}}]}`. Advertise only the supplied tools. If `output` is present, put the JSON matching that schema in `text`. |
| `review` | The verdict requested by `system` for the proposal and its description. Return `None` if the review failed. An accepted proposal still needs any required human approval. |

Return each value paired with the total tokens for that call. Use `None` for unknown usage. Built-in adapters keep the same integer or `None` return contract. Read `result.usage` on the agent result for any reported breakdown. A budgeted turn stops if required usage is unavailable. Let task cancellation propagate through your async client. See [scripted provider cases](../../test/model.py).
