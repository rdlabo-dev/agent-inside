# Use Agent Inside from Python

Ask one question about tonight’s availability for four guests.

[Try the Playground](https://docs.rdlabo.dev/projects/agent-inside/playground/)
with **Python** and **Mock model**. Select **5 guests** to see the available times
narrow to 8 pm. No installation or API key is needed.

To try your own change without a key, [run the lookup locally](../README.md#compare-chat-and-mcp-offline).
Edit one time and check that the app, chat and MCP all return it.
Then [try a booking with approval](../README.md#run-the-booking-demo-offline).

## Ask about a table

**Published package** · Run `python -m pip install --only-binary=agent-inside agent-inside`
and follow the [PyPI version’s example](https://pypi.org/project/agent-inside/)
for its supported platforms and dependencies. The wheel includes the runtime.

**Example below** · Run the following command in a virtual environment for this guide.
Use CPython 3.12+ on Linux (x86_64, arm64), macOS arm64 or Windows x86_64.

```sh
# From the repository root with Rust installed
python -m pip install './sdk/python' openai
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
