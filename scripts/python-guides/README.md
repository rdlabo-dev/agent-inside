<!-- text=readme-dependencies -->
Install Agent Inside.

```sh id=quickstart-install-core
python -m pip install agent-inside
```

```python id=quickstart-define-tables
from agent_inside import memory_storage, tool
from pydantic import PositiveInt

storage = memory_storage()

@tool(enabled=True)
def tables(guests: PositiveInt) -> list[str]:
    """Check table availability tonight"""
    if guests > 6:
        return []
    return ["19:00", "20:00"] if guests <= 4 else ["20:00"]
```

```python id=quickstart-call-tables
times = tables(4, storage=storage)
print(", ".join(times))  # 19:00, 20:00
```

```sh id=quickstart-install-openai
python -m pip install openai
```

<!-- text=readme-api-key -->
The `AsyncOpenAI` client reads the key from this variable automatically.

```python id=quickstart-chat
import asyncio
from openai import AsyncOpenAI
from agent_inside import Agent
from agent_inside.providers import create_openai

async def main():
    async with AsyncOpenAI() as client:
        model = create_openai(client)("gpt-4.1")
        agent = Agent(model, tools=[tables])
        reply = await agent.run("Can you seat four tonight?", storage=storage)
        if reply.status == "completed":
            print(reply.output)

if __name__ == "__main__":
    asyncio.run(main())
```

```sh id=quickstart-install-mcp
python -m pip install "agent-inside[mcp]" uvicorn
```

```python id=quickstart-mcp-server
from agent_inside.mcp import create_mcp_server

app = create_mcp_server(
    "restaurant", version="1", tools=[tables],
    allowed_hosts=["127.0.0.1:8000"],
)
```

<!-- text=readme-serve-mcp -->
Save `tables` and `app` in `restaurant.py` and run `python -m uvicorn restaurant:app`. [Call the tool from an MCP client](../../docs/examples/python-mcp.md#call-the-tool) at `http://127.0.0.1:8000/mcp` and check that a party of four gets `19:00` and `20:00`.
