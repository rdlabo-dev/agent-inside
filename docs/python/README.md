# Use Agent Inside from Python

Ask for a table for four, then change the party size without repeating the question.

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
from agent_inside import Agent, tool

@tool(enabled=True)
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
    print(tables(4))
    async with connect() as model:
        agent = Agent(model, tools=tools)
        thread = agent.thread()
        for question in ("A table for four tonight?", "For six?"):
            result = await thread.run(question)
            if result.finish_reason != "completed":
                raise RuntimeError(result.finish_reason)
            print(result.text)

if __name__ == "__main__":
    asyncio.run(main())
```

Check the direct lookup first. Chat should offer **7 or 8 pm** for four, then **8 pm** for six. The second question
uses the first exchange in the [thread](conversations.md). Change `guests <= 4` to `guests <= 6`
and run again. Both parties should now have the same choice.

Now replace the second question with “For six tomorrow?” The sample
only knows tonight’s times. Check that the answer explains this limit
and makes no claim about tomorrow. See [how review works](../architecture.md#the-turn-loop).

## Use it in your app

Restore `guests <= 4` and “For six?” before continuing. Keep `first.py`. Other modules can
import `tools` without opening a client. Try snippets that use `agent` inside
`async with connect() as model:` after creating the agent.

[Share the same `tools` over MCP](mcp.md) and check that four guests get the
same times. For private availability, [bind the caller’s venue](tools.md#offer-a-tool-only-when-it-is-available)
on each request.

A lookup leaves the booking untouched. Next, [quote a change](tools.md#preview-a-change)
or [connect your frontend](http.md). See the [task index](../README.md) for storage and usage limits.
