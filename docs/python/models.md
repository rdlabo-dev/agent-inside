# Models · Python

The model reads a question, proposes tool calls and writes a reply. The reviewer checks proposals before your app runs them. A single language model can do both jobs. Choose a model that supports function calling when you use tools.

## Connect a model

The `openai` client uses `OPENAI_API_KEY` on the server. The example extracts the party size from a sentence without tools and keeps the conversation in memory. Hosted calls may incur charges.

```python
import asyncio
from openai import AsyncOpenAI
from agent_inside import Agent, memory_storage
from agent_inside.providers import create_openai

async def check_connection(storage):
    async with AsyncOpenAI() as client:
        model = create_openai(client)("gpt-4.1")
        agent = Agent(model)
        result = await agent.run("A guest asks for a table for four. Reply with the number of guests in digits.", storage=storage)
        if result.status == "completed":
            print(result.output)

asyncio.run(check_connection(memory_storage()))
```

### Verify the connection

Expect `4` in the reply. `create_openai` adapts the open client. Keep it open through generation and review.

### What `model` accepts

Pass the object returned by `create_openai(client)("gpt-4.1")`. The string selects a model at the provider. The agent calls methods on the resulting object.

| Option | Python annotation | Required behavior |
| --- | --- | --- |
| `model` | `object` | Provide `generate` for proposals and replies, plus `review` when the same object handles review. For [routing](#route-questions-by-difficulty), pass a dict with a model for each of `routine`, `reasoning` and `advanced`. |
| `reviewer` | `Any` | Provide `review`. A chat adapter, a decision adapter or a [custom implementation](#custom-connections) can supply it. |

<a id="send-an-image"></a>
<a id="send-multiple-files"></a>
<a id="request-a-typed-reply"></a>
<a id="supply-app-facts-for-one-turn"></a>

[Files and typed replies](inputs.md) · [Request context](../guides/context.md)

## Route questions by difficulty

Pass a single model to skip difficulty classification. If you want to reserve a more capable model for harder questions, pass all three tiers together. The same agent can answer a simple lookup and then handle a complex follow-up.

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

result = asyncio.run(plan(memory_storage()))
if result.status == "completed":
    print(result.output)
```

| Tier | Example request |
| --- | --- |
| `routine` | “What time does the restaurant open?” |
| `reasoning` | “Which menu costs less for six people after service charges?” |
| `advanced` | “Plan three dinners for six guests on a $300 budget, accounting for allergies and opening hours.” |

### How the agent selects a model

With all three tiers configured, the SDK makes one extra call to `routine` for each new question. This takes time and counts toward the token budget. Classification uses only the question text, so it can miss details in prior messages, files, tools or app instructions.

If the classifier returns an invalid result or selects `routine` with less than 80% confidence, the SDK uses `reasoning`.

The selected model proposes calls and writes the reply. A successful lookup keeps the same model. When a proposal needs correction, the next attempt moves up one tier, stopping at `advanced`. A new question starts a fresh selection, even in the same thread. Approving, rejecting and restoring skip classification.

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

For “Which times are available for four tonight?”, `model` proposes a `tables` lookup. The reviewer checks that the proposed guest count matches the request. After the lookup, `model` writes the reply. The reviewer never selects a tier.

### How the SDK selects the reviewer

With three tiers, `model` in the list below refers to `routine`. It also handles history compression. Changing tiers during a turn leaves the reviewer unchanged.

1. If you pass `reviewer` to `Agent`, the SDK calls its `review` method.
2. Otherwise the SDK calls `model.review`.

The SDK selects the reviewer when creating the agent. If the reviewer cannot return a valid verdict, the turn stops without switching reviewers.

### When to set `reviewer`

Omit `reviewer` to use the default. To override it, choose one of these alternatives.

| Review option | Value of `reviewer` | How it evaluates a proposal |
| --- | --- | --- |
| Another language model | `google("gemini-2.5-flash")` | The model reads the review instructions and returns a verdict. |
| Decision model | `google.decision_model("gemini-decision-2")` | The Decisions endpoint selects one of the choices supplied by the SDK. |

For requests with attachments and visible tools, choose a language model that supports the file formats. With a text-only decision reviewer, the SDK rejects those requests before generating a proposal or reply. With three tiers, the classification call may already have incurred a charge.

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
