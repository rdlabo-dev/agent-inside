# Use Agent Inside from Python

Ask one question about tonight’s availability for four guests.

[Try the Playground](https://docs.rdlabo.dev/projects/agent-inside/playground/)
with **Python** and **Mock model**. Select **5 guests** to see the available times
narrow to 8 pm. No installation or API key is needed.

## Try a read without a model

Use standard CPython 3.12+ on Linux (x86_64, arm64), macOS arm64 or
Windows x86_64. The 0.3.0 wheel includes the runtime. If that version is
unavailable, follow the [published version's guide](https://pypi.org/project/agent-inside/).

```sh
python -m pip install --only-binary=agent-inside 'agent-inside==0.3.0'
```

Save this as `hours.py` and run `python hours.py`. Expect `5 to 9 pm`.

```python
def hours() -> str:
    """Opening hours today."""
    return "5 to 9 pm"


print(hours())
```

## Test the agent offline

Append this to `hours.py` and run it again. Expect the same time twice.
Change the function and both lines change. Only model responses are scripted.

```python
import asyncio
from agent_inside import Agent


class OfflineModel:
    def generate(self, question, *, history, **kwargs):
        if not history:
            return {"calls": [{"name": "hours", "args": {}}]}
        return {"text": history[-1]["results"][0]}

    def review(self, question, proposal, **kwargs):
        return "accept"


agent = Agent(OfflineModel(), tools=[hours])
print(asyncio.run(agent.run("When are you open?")).text)
```

Replace `OfflineModel()` with your [model](providers/README.md) for real
questions. Keep the same function. Never use a scripted review in production.

## Ask about a table

To add a typed input and a live connection, install the client in the same
environment.

```sh
python -m pip install openai
```

Already have a [model connection](providers/README.md)? Yield it from `connect()` in place of the OpenAI client setup. To try the whole conversation, save this as `first.py`. Set `OPENAI_API_KEY` and `OPENAI_MODEL`
on the server and choose a model that supports forced function selection
and `parallel_tool_calls`.
Running `python first.py` makes **paid requests** for generation and review.

```python
import asyncio
import os
from contextlib import asynccontextmanager
from agent_inside import Agent

def tables(guests: int) -> list[str]:
    """Find tables tonight"""
    if guests < 1:
        raise ValueError("Expected at least one guest")
    if guests > 6:
        return []
    return ["7 pm", "8 pm"] if guests <= 4 else ["8 pm"]

tools = [tables]

@asynccontextmanager
async def connect():
    from agent_inside.providers import chat
    from openai import AsyncOpenAI

    async with AsyncOpenAI(max_retries=0) as client:
        yield chat(client.chat.completions.create, model=os.environ["OPENAI_MODEL"])

async def main():
    async with connect() as model:
        agent = Agent(model, tools=tools)
        result = await agent.run("A table for four tonight?")
        if result.finish_reason != "completed":
            raise RuntimeError(result.finish_reason)
        print(result.text)

if __name__ == "__main__":
    asyncio.run(main())
```

Expect **7 or 8 pm**. To check the lookup without a model, call
`tables(4)`. To follow up with “For six?”,
[use a thread](conversations.md) from the first turn.

## Use it in your app

Keep `first.py`. Other modules can
import `tools` without opening a client. Try snippets that use `agent` inside
`async with connect() as model:` after creating the agent.

[Share the same `tools` over MCP](mcp.md) and check that four guests get the
same times. For private availability, [bind the caller’s venue](tools.md#offer-a-tool-only-when-it-is-available)
on each request.

A lookup leaves the booking untouched. Next, [quote a change](tools.md#preview-a-change)
or [connect your frontend](http.md). See the [task index](../README.md) for storage and usage limits.
