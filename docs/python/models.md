# Models · Python

The model reads a question, proposes tool calls and writes a reply. The reviewer checks proposals before your app runs them. A single language model can do both jobs. Choose a model that supports function calling when you use tools.

## Connect a model

The `openai` client uses `OPENAI_API_KEY` on the server. Ask the model to extract a party size from a sentence. The app passes the guest’s scoped `storage` to keep the conversation. This check needs no tools. Hosted calls may incur charges.

```python
from openai import AsyncOpenAI
from agent_inside import Agent
from agent_inside.providers import create_openai

async def check_connection(storage):
    async with AsyncOpenAI() as client:
        model = create_openai(client)("gpt-4.1")
        agent = Agent(model)
        result = await agent.run("A guest asks for a table for four. Reply with the number of guests in digits.", storage=storage)
        if result.status == "completed":
            print(result.output)

await check_connection(storage)
```

### Verify the connection

Expect `4` in the reply. `create_openai` adapts the open client. Keep it open through generation and review.

### What `model` accepts

Pass the object returned by `create_openai(client)("gpt-4.1")`. The string selects a model at the provider. The agent calls methods on the resulting object.

| Option | Python annotation | Required behavior |
| --- | --- | --- |
| `model` | `object` | Provide `generate` for proposals and replies, plus `review` when the same object handles review. |
| `reviewer` | `Any` | Provide `review`. A chat adapter, a decision adapter or a [custom implementation](#custom-connections) can supply it. |

<a id="send-an-image"></a>
<a id="send-multiple-files"></a>
<a id="request-a-typed-reply"></a>
<a id="supply-app-facts-for-one-turn"></a>

[Files and typed replies](inputs.md) · [Request context](../guides/context.md)

The SDK uses the configured `model` for proposals and replies. It does not classify the first message to choose a model. If your app routes requests by difficulty, select the model in your app before creating the agent. `reviewer` only controls review.

## Swap the connection

Change the connection, then repeat the same check. This lets you compare providers without changing your tools.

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

Close the client after use.

### Check endpoint support

Verify function calls and review responses with the target endpoint. Typed replies also require JSON schema support. Check file formats, usage counts and cancellation for each connection. A compatible chat route alone does not supply a Decisions endpoint.

[Transport tests](../../test/providers.py) use the official SDKs with local responses.

<a id="choose-a-separate-reviewer"></a>
<a id="decision-models"></a>

## Choose a reviewer

For “Which times are available for four tonight?”, `model` proposes a `tables` lookup. The reviewer checks that the proposed guest count matches the request. After the lookup, `model` writes the reply. The same `model` also compresses history when needed.

### How the SDK selects the reviewer

1. If you pass `reviewer` to `Agent`, the SDK calls its `review` method.
2. Otherwise the SDK calls `model.review`.

The SDK selects the reviewer when creating the agent. If the reviewer cannot return a valid verdict, the turn stops without switching reviewers.

### When to set `reviewer`

Omit `reviewer` to use the default. To override it, choose one of these alternatives.

| Review option | Value of `reviewer` | How it evaluates a proposal |
| --- | --- | --- |
| Another language model | `google("gemini-2.5-flash")` | The model reads the review instructions and returns a verdict. |
| Decision model | `google.decision_model("gemini-decision-2")` | The Decisions endpoint selects one of the choices supplied by the SDK. |

For requests with attachments and visible tools, choose a language model that supports the file formats. A text-only decision reviewer causes the SDK to reject those requests before generation.

### Example with a separate reviewer

The app supplies a `tables` lookup that returns 19:00 and 20:00 for four guests. The Google reviewer uses `google-genai` and `GEMINI_API_KEY`.

```python
from openai import AsyncOpenAI
from google import genai
from agent_inside import Agent
from agent_inside.providers import create_google, create_openai

async def ask(tables, storage):
    async with AsyncOpenAI() as client, genai.Client().aio as gemini:
        model = create_openai(client)("gpt-4.1")
        google = create_google(gemini)
        reviewer = google("gemini-2.5-flash")
        agent = Agent(model, reviewer=reviewer, tools=[tables])
        return await agent.run("Which times are available for four tonight?", storage=storage)

result = await ask(tables, storage)
if result.status == "completed":
    print(result.output)
```

Here the OpenAI model proposes the lookup and Google reviews it. If accepted, `tables` supplies both times and the OpenAI model writes the reply. To use a decision model for the same lookup, only the value of `reviewer` changes.

### What the reviewer checks

- Tool calls. If the guest asks for four seats and the model proposes six, the reviewer can reject the arguments. The SDK skips that call and lets the model correct it or ask for clarification.
- Generated replies. When an action is available, the reviewer also checks whether a reply claims a change that never happened. The SDK can ask the model to correct a false claim within the remaining turn budget. Read-only turns skip this check.

Review shares the turn budget. The reviewer sees argument descriptions and, for multi-tool lookups, the names and fields of other authorized reads. A successful review cannot supply a guest’s [approval](approval.md).

### Decision endpoint support

Use `create_openai(client).decision_model(id)` for OpenAI-compatible Decisions endpoints, including Vercel AI Gateway. Use an async client to support cancellation.

## Custom connections

### Try a provider without an API key

This offline example exercises the SDK without a provider account. It answers one fixed question and declines to review any proposal.

```python
from agent_inside import Agent

class Hours:
    async def generate(self, question, *, tools, system, history, output=None, files=()):
        if question != "When do you close?" or tools or output or files:
            return None, 0
        return {"text": "We close at 8 pm."}, 0

    async def review(self, question, proposal, *, system, history, description, files=()):
        return None, 0

answer = await Agent(Hours()).run("When do you close?", storage=storage)
assert answer.status == "completed" and answer.output == "We close at 8 pm."
```

### Implement `generate` and `review`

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

For a real connection, forward the supplied system instructions, question, history and [files](inputs.md#files) on each applicable call. Keep private application context out of model requests.

| Method | What to return |
| --- | --- |
| `generate` | `{"text": "..."}` or `{"calls": [{"name": "tables", "args": {"guests": 4}}]}`. Advertise only the supplied tools. If `output` is present, put the JSON matching that schema in `text`. |
| `review` | The verdict requested by `system` for the proposal and its description. Return `None` if the review failed. An accepted proposal still needs any required human approval. |

Return each value paired with the total tokens for that call. Use `None` for unknown usage. A budgeted turn stops if required usage is unavailable. Let task cancellation propagate through your async client. See [scripted provider cases](../../test/model.py).

## Provider reference

The provider helpers live in `agent_inside.providers`.

| Call | Required inputs | Returns |
| --- | --- | --- |
| `create_openai(client)` | Async OpenAI client | Provider with chat and `decision_model(model)`. |
| `create_google(client)` | Async Google client | Provider with chat and `decision_model(model)`. |
| `chat(create, model=...)` | Chat Completions callable and model ID | Chat adapter. |
| `decision(resource, model=...)` | Decisions resource and model ID | Choice reviewer. |
