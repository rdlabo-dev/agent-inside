# Switch models · Python

<a id="connect-a-model"></a>

## Try a smaller model

Try a smaller model with the same `tables` lookup. Replace the agent setup in [Quick Start](README.md#2-use-the-tool-in-chat) inside the open client block.

```python
model = create_openai(client)("gpt-4.1-mini")
agent = Agent(model, tools=[tables])
```

Ask for four seats again. The reply can sound different, but the available times should still be 19:00 and 20:00. Choose a model that supports tool calls. Hosted requests may incur charges.

[Connect another provider](../reference/python-models.md#swap-the-connection)

## Route questions by difficulty

Pass a single model to skip difficulty classification. If you want to reserve a more capable model for harder questions, pass all three tiers together. The same agent can answer a simple lookup and then handle a complex follow-up.

```python
import asyncio

async def plan(storage):
    async with AsyncOpenAI() as client:
        openai = create_openai(client)
        agent = Agent({
            "routine": openai("gpt-4.1-nano"),
            "reasoning": openai("gpt-4.1-mini"),
            "advanced": openai("gpt-4.1"),
        }, tools=[tables])
        return await agent.run("Plan three dinners for six guests on a $300 budget.", storage=storage)

result = asyncio.run(plan(storage))
if result.status == "completed":
    print(result.output)
```

## Choose a reviewer

For “Which times are available for four tonight?”, `model` proposes a `tables` lookup. The reviewer checks that the proposed guest count matches the request. After the lookup, `model` writes the reply. The reviewer never selects a tier.

The app supplies a `tables` lookup that returns 19:00 and 20:00 for four guests. The Google reviewer uses `google-genai` and `GEMINI_API_KEY`.

```python
import asyncio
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

result = asyncio.run(ask(tables, storage))
if result.status == "completed":
    print(result.output)
```

Here the OpenAI model proposes the lookup and Google reviews it. If accepted, `tables` supplies both times and the OpenAI model writes the reply.

[Provider options, routing and review](../reference/python-models.md)
