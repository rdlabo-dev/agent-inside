# クイックスタート（Python）

「今夜、4人で座れますか？」に答える `tables` を一度定義し、アプリ、チャット、MCP から使ってみましょう。

## インストール

```sh
python -m pip install agent-inside
```

## 1. ツールを直接呼び出す

<!-- quickstart python -->

```python
from agent_inside import memory_storage, tool

storage = memory_storage()

@tool(enabled=True)
def tables(guests: int) -> list[str]:
    """今夜の空席を調べる"""
    if guests < 1:
        raise ValueError("人数は1以上で指定してください")
    if guests > 6:
        return []
    return ["19:00", "20:00"] if guests <= 4 else ["20:00"]

print(", ".join(tables(4, storage=storage)))  # 19:00, 20:00
```

## 2. チャットでツールを使う

サーバーに `OPENAI_API_KEY` を設定します。外部のモデルを呼び出すと料金が発生することがあります。

```sh
python -m pip install openai
```

```python
from openai import AsyncOpenAI
from agent_inside import Agent
from agent_inside.providers import create_openai

# アプリの非同期ハンドラー内
async with AsyncOpenAI() as client:
    model = create_openai(client)("gpt-4.1")
    agent = Agent(model, tools=[tables])
    reply = await agent.run("今夜、4人で座れますか？", storage=storage)
    if reply.status == "completed":
        print(reply.output)
```

> 19時と20時に空席があります。

## 3. MCP でツールを公開する

モデルも API キーも不要です。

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

ASGI の `app` を `127.0.0.1:8000` で起動します。リクエストは `/mcp` で受け付けます。[MCP クライアントから `tables` を呼び出してみましょう](../examples/python-mcp.md)。
