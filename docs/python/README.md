# Quick Start · Python

Find a table for four. Then give chat and an MCP client the same lookup.

## 1. Call a tool directly

Use Python 3.12+. You can run this step without an API key.

```sh
python -m pip install agent-inside
```

Save this as `restaurant.py`.

<!-- quickstart python -->

```python
from agent_inside import tool

@tool(enabled=True)
def tables(guests: int) -> list[str]:
    """Find tables tonight"""
    if guests < 1:
        raise ValueError("Expected a positive guest count")
    if guests > 6:
        return []
    return ["19:00", "20:00"] if guests <= 4 else ["20:00"]

print(", ".join(tables(4)))  # 19:00, 20:00
```

```sh
python restaurant.py
```

You should see `19:00, 20:00`. Try six guests and only `20:00` remains.

## 2. Use the tool in chat

Set `OPENAI_API_KEY` in your server environment. This example makes paid model calls.

```sh
python -m pip install openai
```

Append this to `restaurant.py` and run `python restaurant.py` again.

```python
import asyncio
from openai import AsyncOpenAI
from agent_inside import Agent, memory_storage
from agent_inside.providers import create_openai

async def main():
    async with AsyncOpenAI() as client:
        storage = memory_storage()
        model = create_openai(client)("gpt-4.1")
        agent = Agent(model, tools=[tables])
        reply = await agent.run("A table for four tonight?", storage=storage)
        if reply.status == "completed":
            print(reply.output)

if __name__ == "__main__":
    asyncio.run(main())
```

> We have tables at 7 PM and 8 PM.

The wording can vary. `tables` supplies the times. `memory_storage()` keeps the conversation in memory so you can [ask a follow-up](storage.md).

## 3. Expose the tool over MCP

For MCP alone, skip step 2. The server needs no model or API key.

```sh
python -m pip install "agent-inside[mcp]"
```

Append this to `restaurant.py`.

```python
from agent_inside.mcp import create_mcp_server

app = create_mcp_server(
    "restaurant", version="1", tools=[tables],
    allowed_hosts=["127.0.0.1:8000"],
)
```

The server now has a public `tables` tool. [Connect an MCP client](mcp.md) and call it with `{"guests": 4}` to get the same two times.

## What if the guest wants to change a booking?

The guest approves $200, but the total has gone up to $220. Agent Inside asks again before saving the change.

[Try it without an API key](https://docs.rdlabo.dev/projects/agent-inside/playground/?demo=restaurant&scenario=reapproval) · [Add approval](approval.md)
