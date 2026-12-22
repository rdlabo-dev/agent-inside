# Get started with Python

Calculate the price of dinner for four. Then reuse `total` in chat or MCP.

## Wrap your own function

Wheels support standard CPython 3.12+ on Linux with glibc 2.17+ (x86-64 and arm64), macOS arm64 and Windows x86-64. Use a virtual environment. Save the code as `lookup.py` and run `python lookup.py`.

```sh
python -m pip install agent-inside==0.3.0
```

```python
from agent_inside import tool

@tool()
def total(guests: int) -> int:
    """Dinner price in yen"""
    if guests < 1:
        raise ValueError("Expected a positive guest count")
    return guests * 5000

print(total(4))
```

It prints **20000**. Your app can call this [read tool](../concepts/tools.md) without a model.

## Ask in chat

[Try chat in the Playground](https://docs.rdlabo.dev/projects/agent-inside/playground/) with the mock model. No API key is required.

To use a paid model with your lookup, set `OPENAI_API_KEY` on your server and append this example to the lookup file.

`python -m pip install openai`

```python
import asyncio
from openai import AsyncOpenAI
from agent_inside import Agent
from agent_inside.providers import create_openai

async def main():
    async with AsyncOpenAI() as client:
        openai = create_openai(client)
        agent = Agent(openai("gpt-4.1"), tools=[total])
        reply = await agent.run("What would dinner for four cost in yen?")
        if reply.finish_reason != "completed":
            raise RuntimeError(reply.finish_reason)
        print(reply.text)

asyncio.run(main())
```

Run the file again. The answer should quote ¥20,000. The model chooses the wording. For follow-ups, start with `thread = agent.thread()` and use `await thread.run(question)` for every turn. See [how the agent loop works](../concepts/agent-loop.md). Keep these calls inside the client block. [Use shared storage](../concepts/agent-loop.md#choose-a-conversation-lifetime) to reopen a thread across requests.

## Expose the same lookup over MCP

Start with the [original lookup](#wrap-your-own-function) and omit the chat block so loading the server never starts a paid model call. For this public price, change `@tool()` to `@tool(enabled=True)`. Private tools need a permission check against the authenticated caller. Append the server setup to the lookup file.

`python -m pip install "agent-inside[mcp]==0.3.0"`

```python
from agent_inside.mcp import create_mcp_server

app = create_mcp_server("dinner", version="1", tools=[total], allowed_hosts=["example.org"])
```

Replace `example.org` with your host and mount `app` as an ASGI app. [Authenticate requests](mcp.md) before serving the endpoint. An MCP client can call `total` with `{"guests": 4}` to get ¥20,000.

## Approve and recover a change

Start with the [booking tools](../../test/booking.py). [Preview the change, ask for approval and restore a lost reply](drafts.md#from-a-question-to-a-confirmed-change). Use the service receipt to confirm a write.

## Use your existing server

Mount `agent.handle` as an ASGI handler for HTTP requests. For private tools, pass the signed-in user's context on every request. See the [ASGI example](../../test/app_http.py) for JSON and streaming responses.

Send JSON by POST. Request `text/event-stream` for progress events. The handler uses `Accept` weights, defaults to JSON and returns 406 before running the agent if neither format is acceptable.

## Reuse Python types

Declare the public result in the return annotation. The [booking example](../../test/booking.py) uses a `TypedDict` for the receipt. Keep the host's `context` keyword-only so it stays out of model arguments.

## Next steps

- [Draft, edit and approve a change in an existing form](drafts.md)
- [Model connections, files and typed replies](models.md)
- [Protect MCP and approve changes](mcp.md)
- [Page through results and understand conversation limits](../../BUILD.md#paging-and-conversation-limits)
- [Serve chat over HTTP](../../BUILD.md#app-http-endpoint)
- [API reference](../api/python.md)
- [Differences from the previous SDK](migration.md)
