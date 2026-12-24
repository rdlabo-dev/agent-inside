# Quick Start · Python

A table for four tonight? Define `tables` once and use it in your app, in chat and over MCP.

[Try it in the Playground without an API key](https://docs.rdlabo.dev/projects/agent-inside/playground/?demo=restaurant&sdk=py)

## Install

```sh
python -m pip install agent-inside
```

## 1. Call a tool directly

The first lookup runs without an API key.

<!-- quickstart python -->

```python
from agent_inside import memory_storage, tool

storage = memory_storage()

@tool(enabled=True)
def tables(guests: int) -> list[str]:
    """Find tables tonight"""
    if guests < 1:
        raise ValueError("Expected a positive guest count")
    if guests > 6:
        return []
    return ["19:00", "20:00"] if guests <= 4 else ["20:00"]

print(", ".join(tables(4, storage=storage)))  # 19:00, 20:00
```

For six guests, only `20:00` is available.

> On 0.6.1, use `tables(4)` for the direct call.

## 2. Use the tool in chat

Set `OPENAI_API_KEY` on the server. Hosted calls may incur charges.

```sh
python -m pip install openai
```

```python
from openai import AsyncOpenAI
from agent_inside import Agent
from agent_inside.providers import create_openai

# Inside your app’s async handler
async with AsyncOpenAI() as client:
    model = create_openai(client)("gpt-4.1")
    agent = Agent(model, tools=[tables])
    reply = await agent.run("A table for four tonight?", storage=storage)
    if reply.status == "completed":
        print(reply.output)
```

> We have tables at 7 PM and 8 PM.

[Ask “What about six?”](storage.md) with the same `storage`.

## 3. Expose the tool over MCP

Register `tables` directly. The MCP server needs no model or API key.

```sh
python -m pip install "agent-inside[mcp]"
```

```python
from agent_inside.mcp import create_mcp_server

app = create_mcp_server(
    "restaurant", version="1", tools=[tables],
    allowed_hosts=["127.0.0.1:8000"],
)
```

Serve the ASGI `app` at `127.0.0.1:8000`. It handles requests at `/mcp`. [Call `tables` from an MCP client](../examples/python-mcp.md).

## Change a booking

If the total changes from $200 to $220 before approval, Agent Inside asks again.

[Try it without an API key](https://docs.rdlabo.dev/projects/agent-inside/playground/?demo=restaurant&scenario=reapproval&sdk=py) · [Add approval](approval.md)
