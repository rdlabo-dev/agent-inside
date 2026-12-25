# ツール（Python）

## ツールを作る

### 既存の照会をツールにする

レストランのアプリに次の空席確認処理があるとします。

```python
def find_tables(guests: int) -> list[str]:
    if guests < 1:
        raise ValueError("人数は1以上で指定してください")
    if guests > 6:
        return []
    return ["19:00", "20:00"] if guests <= 4 else ["20:00"]
```

関数の説明で、いつ呼び出すかをチャットと MCP に伝えます。SDK は関数の型注釈から入出力の型を読み取ります。

```python
from agent_inside import memory_storage, tool

@tool(enabled=True)
def tables(guests: int) -> list[str]:
    """今夜の空席を調べる"""
    return find_tables(guests)
```

### モデルを使わずに照会をテストする

```python
storage = memory_storage()
assert tables(4, storage=storage) == ["19:00", "20:00"]
assert tables(6, storage=storage) == ["20:00"]
assert tables(7, storage=storage) == []
```

## コンテキストとアクセス制御

### ツールにサービスを渡す

呼び出し元が渡すのは予約 ID だけです。アプリはログイン中の利用者の権限と、その利用者に範囲を限定したサービスを `context` で渡します。

```python
from collections.abc import Callable
from dataclasses import dataclass
from typing import TypedDict

class Booking(TypedDict):
    guests: int
    total: int

@dataclass
class Guest:
    can_view: bool
    find_booking: Callable[[str], Booking]

@tool(enabled=lambda guest: guest.can_view)
def get_booking(booking_id: str, *, context: Guest) -> Booking:
    """予約 ID から人数と合計金額（ドル）を取得する。"""
    return context.find_booking(booking_id)

context = Guest(can_view=True, find_booking=lambda _: Booking(guests=2, total=100))
print(get_booking("B42", context=context, storage=storage))  # {'guests': 2, 'total': 100}
```

### アクセス規則を共有する

予約の閲覧権限がなくても空席は確認できます。非公開の予約照会はチャットと MCP では非表示になり、直接呼び出すと失敗します。

```python
from dataclasses import replace

denied = replace(context, can_view=False)
try:
    get_booking("B42", context=denied, storage=storage)
except PermissionError:
    pass
else:
    raise AssertionError("非公開の予約にアクセスできてしまいました")
```

アプリでは認証済みのリクエストから権限を取得します。予約サービスでは照会のたびに所有者を確認します。

## 複数のツールを使う

両方のツールを[チャットモデル](agent.md#チャットを作る)と MCP サーバーに登録します。MCP ではツールごとに `enabled` の明示が必要です。呼び出しのたびに認証済みリクエストから利用者を特定します。

```python
from agent_inside import Agent
from agent_inside.mcp import create_mcp_server

tools = [tables, get_booking]
agent = Agent(model, tools=tools)

# チャットのハンドラー内
reply = await agent.run("予約 B42 は何人ですか？", context=context, storage=storage)

# アプリの authenticated_guest(request) は MCP リクエストごとに Guest を返す
app = create_mcp_server(
    "restaurant", version="1", tools=tools,
    context=authenticated_guest, allowed_hosts=["booking.example.com"],
)
```

2つのアカウントで試します。両方の `tools/list` に `tables` が表示され、権限がある利用者だけに予約照会が表示されることを確認します。他人の予約も指定し、サービスが拒否することを確認します。

### 照会と変更を分ける

「予約は何人ですか？」には照会を使います。「4人に変更してください」には別の[プレビュー付きアクション](approval.md#アクションを定義する)を使います。

[ツールのオプションと直接呼び出し](../reference/python-tools.md)
