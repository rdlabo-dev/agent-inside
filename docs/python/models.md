# Models · Python

Use a model that supports function calling for tools. The same model reviews proposed calls by default.

## Connect a model

Set `OPENAI_API_KEY` on the server. Install `openai` alongside `agent-inside`. The example uses your existing `tables` tool. Calling `ask` makes paid requests.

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

## Route questions by difficulty

A single model answers every question without a classification call. To reserve a more capable model for harder questions, pass all three models together.

```python
async def plan(storage):
    async with AsyncOpenAI() as client:
        openai = create_openai(client)
        agent = Agent({
            "routine": openai("gpt-4.1-nano"),
            "reasoning": openai("gpt-4.1-mini"),
            "advanced": openai("gpt-4.1"),
        })
        return await agent.run("Plan three dinners for six guests on a $300 budget.", storage=storage)
```

| Tier | Example request |
| --- | --- |
| `routine` | “What time does the restaurant open?” |
| `reasoning` | “Which menu costs less for six people after service charges?” |
| `advanced` | “Plan three dinners for six guests on a $300 budget, accounting for allergies and opening hours.” |

At the start of each question, `routine` makes one extra call to classify the question text. This adds latency and counts toward the token budget. The classifier sees no tools, files, prior messages or app instructions. It may miss complexity that depends on those details. An invalid classification or a `routine` prediction below 80% confidence selects `reasoning`.

The selected model proposes calls and writes the reply. A successful lookup keeps the same model. When a proposal needs correction, the next attempt moves up one tier, stopping at `advanced`. Approving or rejecting a pending change skips classification.

By default, `routine` handles history compression and supplies the reviewer. An explicit `reviewer` stays fixed across tiers.

## Swap the connection

| Provider | Connection |
| --- | --- |
| OpenAI | `create_openai(client)(id)` |
| Anthropic | [Compatibility endpoint](https://platform.claude.com/docs/en/api/openai-sdk) |
| Google | `create_google(gemini)(id)` |
| OpenRouter | `base_url="https://openrouter.ai/api/v1"` |
| Vercel | Use a configured Chat Completions client |
| Workers AI | [Workers AI account endpoint](https://developers.cloudflare.com/workers-ai/configuration/open-ai-compatibility/) |
| LiteLLM | `chat(acompletion, model=id)` |

`create_openai(client)` uses Chat Completions. For compatible endpoints, configure the client's base URL and API key first. For a standalone callable such as LiteLLM's `acompletion`, import `chat` from `agent_inside.providers`.

To point the same adapter at a Chat Completions service, pass its API root when building the client.

```python
import os
from openai import AsyncOpenAI
from agent_inside.providers import create_openai

client = AsyncOpenAI(base_url=os.environ["CHAT_BASE_URL"], api_key=os.environ["CHAT_API_KEY"])
model = create_openai(client)(os.environ["CHAT_MODEL"])
```

Close the client after use. Verify function calls and review responses with the target endpoint. Typed replies also require JSON schema support. Check file formats, usage counts and cancellation for each connection. A compatible chat route alone does not supply a Decisions endpoint.

Feature coverage varies by model and endpoint. [Transport tests](../../test/providers.py) use the official SDKs with local responses.

## Choose a separate reviewer

To review proposed calls with Google, install `google-genai` and set `GEMINI_API_KEY` alongside `OPENAI_API_KEY`. This example uses your `tables` tool. Calling `ask` makes paid requests.

```python
from openai import AsyncOpenAI
from google import genai
from agent_inside import Agent
from agent_inside.providers import create_google, create_openai

async def ask(question):
    async with AsyncOpenAI() as client, genai.Client().aio as gemini:
        model = create_openai(client)("gpt-4.1")
        google = create_google(gemini)
        reviewer = google("gemini-2.5-flash")
        agent = Agent(model, reviewer=reviewer, tools=[tables])
        return await agent.run(question)
```

Review shares the turn budget. The reviewer sees argument descriptions and, for multi-tool lookups, the names and fields of other authorized reads. By default, changes still require [human approval](../guides/approval.md).

### Decision models

For text reviews, replace the `reviewer` assignment above with `reviewer = google.decision_model("gemini-decision-2")`. The agent supplies the questions and checks the answers.

Use `create_openai(client).decision_model(id)` for OpenAI-compatible Decisions endpoints, including Vercel AI Gateway. Use an async client to support cancellation. An incomplete or refused review stops the turn without switching models.

A text-only choice service cannot review attachments. With visible tools the SDK rejects files before generation. Either choose a reviewer that supports the formats or ask a question without tools.

The provider helpers live in `agent_inside.providers`.

| Call | Required inputs | Returns |
| --- | --- | --- |
| `create_openai(client)` | Async OpenAI client | Provider with chat and `decision_model(model)`. |
| `create_google(client)` | Async Google client | Provider with chat and `decision_model(model)`. |
| `chat(create, model=...)` | Chat Completions callable and model ID | Chat adapter. |
| `decision(resource, model=...)` | Decisions resource and model ID | Choice reviewer. |

## Custom connections

| Argument | Used by | Meaning |
| --- | --- | --- |
| `question` | Both | Current user message. |
| `system` | Both | Instructions for this call. |
| `history` | Both | Ordered conversation and tool results. |
| `files` | Both, optional | [Attachments](inputs.md#files), empty by default. |
| `tools` | `generate` | Available tool definitions. |
| `output` | `generate`, optional | Requested reply schema, absent for ordinary text. |
| `proposal` | `review` | Candidate to evaluate. |
| `description` | `review` | Description supplied for review. |
| `brief`, `verdict_request` | Extended review | Additional context and verdict instructions when supported. |

This offline example exercises the SDK without a provider account. It answers one fixed question and declines to review any proposal.

```python
import asyncio
from agent_inside import Agent

class Hours:
    async def generate(self, question, *, tools, system, history, output=None, files=()):
        if question != "When do you close?" or tools or output or files:
            return None, 0
        return {"text": "We close at 8 pm."}, 0

    async def review(self, question, proposal, *, system, history, description, files=()):
        return None, 0

answer = asyncio.run(Agent(Hours()).run("When do you close?"))
assert answer.status == "completed" and answer.output == "We close at 8 pm."
```

For a real connection, forward the supplied system instructions, question, history and [files](inputs.md#files) on each applicable call. Keep private application context out of model requests.

| Method | What to return |
| --- | --- |
| `generate` | `{"text": "..."}` or `{"calls": [{"name": "tables", "args": {"guests": 4}}]}`. Advertise only the supplied tools. If `output` is present, put the JSON matching that schema in `text`. |
| `review` | The verdict requested by `system` for the proposal and its description. Return `None` if the review failed. An accepted proposal still needs any required human approval. |

Return each value paired with the total tokens for that call. Use `None` for unknown usage. A budgeted turn stops if required usage is unavailable. Let task cancellation propagate through your async client. See [scripted provider cases](../../test/model.py).
