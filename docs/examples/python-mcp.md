# MCP サーバーとクライアント（Python）

## ローカルサーバーを起動する

モデルや API キーを使わずに、公開の空席照会をローカルで試します。

```sh
python -m pip install "agent-inside[mcp]"
```

```python
from agent_inside import tool
from agent_inside.mcp import create_mcp_server

@tool(enabled=True)
def tables(guests: int) -> list[str]:
    """今夜の空席を調べる"""
    if guests < 1:
        raise ValueError("人数は1以上で指定してください")
    if guests > 6:
        return []
    return ["19:00", "20:00"] if guests <= 4 else ["20:00"]

app = create_mcp_server(
    "restaurant", version="1", tools=[tables],
    allowed_hosts=["127.0.0.1:8000"],
)
```

```sh
python -m pip install uvicorn
```

```python
import uvicorn

uvicorn.run(app, host="127.0.0.1", port=8000)
```

## ツールを呼び出す

Streamable HTTP クライアントで `http://127.0.0.1:8000/mcp` に接続します。ツール一覧を取得し、`{"guests": 4}` で `tables` を呼び出すと `19:00` と `20:00` が返ります。6人に変えると `20:00` だけになります。

非公開データを扱う場合は、リクエストごとに[アクセス権を確認](../python/tools.md#2-キーワード引数-context-を使ってアプリの情報を渡す)します。

## 既存のサーバーにツールを追加する

トランスポートを接続する前に、SDK の既存の `Server` に公開の照会を登録します。

```python
from agent_inside.mcp import register_tools

register_tools(server, tools=[tables])
```

登録時に一覧取得と呼び出しのハンドラーが設定されます。すでにツールを扱うサーバーには登録できません。

`x-mcp-header` パラメーターを使う場合は `Server.get_tool_input_schema` を未設定にします。SDK は呼び出し元に見えるツールからスキーマを探します。

## リクエストを認証する

非公開のサーバーでは [OAuth を設定して呼び出し元を検証](../python/authorization.md#oauth-で-mcp-サーバーを保護する)し、サービスで予約の所有者を確認します。

## ホストで変更を承認する

[予約アクションを登録し、利用者の判断を受け取ります](../python/approval.md#mcp-で承認を求める)。変更案を表示する前にサーバーのバージョンとスレッド ID を保存してください。

### 応答を受け取れなかった場合

サーバーと同じアクションとバージョンを使い、認証済みの利用者と予約にストレージの範囲を限定します。切断後は `tools/call` を再送せず、同じ設定と所有者の最新のコンテキストで保存済みのスレッドを開き直します。

```python
access = dict(context=context, storage=storage_for(context), version=version)
result = await update_booking.restore(thread_id, **access)
```

承認待ちなら変更案を再表示します。明示的な承認を得たら `await update_booking(action_id=result.action_id, action="approve", **access)` を実行します。結果が不明な場合は[元の操作を確認](../python/approval.md#承認後に応答が届かなかった場合)します。

[MCP サーバーのオプションとアクセス規則](../reference/python-mcp.md)
