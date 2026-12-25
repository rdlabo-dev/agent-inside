<!-- text=readme-dependencies -->
Agent Inside をインストールします。

```sh id=quickstart-install-core
python -m pip install agent-inside
```

```python id=quickstart-define-tables
from agent_inside import memory_storage, tool
from pydantic import PositiveInt

storage = memory_storage()

@tool(enabled=True)
def tables(guests: PositiveInt) -> list[str]:
    """今夜の空席を調べる"""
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
クラス `AsyncOpenAI` は、この環境変数から API キーを自動的に読み取ります。

```python id=quickstart-chat
import asyncio
from openai import AsyncOpenAI
from agent_inside import Agent
from agent_inside.providers import create_openai

async def main():
    async with AsyncOpenAI() as client:
        model = create_openai(client)("gpt-4.1")
        agent = Agent(model, tools=[tables])
        reply = await agent.run("今夜、4人で座れますか？", storage=storage)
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
関数 `tables` と変数 `app` を同じファイル `restaurant.py` に保存し、`python -m uvicorn restaurant:app` で起動します。接続先は `http://127.0.0.1:8000/mcp` です。[MCP クライアントから呼び出して](../../docs/examples/python-mcp.md#ツールを呼び出す)、4人なら `19:00` と `20:00` が返ることを確認しましょう。
