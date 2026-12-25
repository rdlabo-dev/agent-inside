<!-- text=tools-overview -->
ここでは、デコレーター `@tool` と関数の型注釈の役割と、ツールの拡張方法やテスト方法について解説します。

<!-- text=tools-schema -->
SDK は関数の型注釈から入出力のスキーマを作ります。引数 `guests` に指定した型 `PositiveInt` は、正の整数を表す Pydantic の型です。

<!-- text=tools-definition -->
| 定義する場所 | 役割 | 関数 `tables` での例 |
| --- | --- | --- |
| docstring | AI チャットや MCP クライアントにツールの用途を伝える | 「今夜の空席を調べる」と説明する |
| `enabled` | 真偽値または関数で利用条件を指定する | `True` を指定し、誰でも空席を調べられるようにする |
| 引数の型注釈 | 実行前に引数を検証する | 人数を表す引数 `guests` が正の整数かを確認する |
| 戻り値の型注釈 | 戻り値を検証する | 空き時間が文字列のリストかを確認する。空席がない場合の `[]` も有効 |
| 関数本体 | 検証済みの引数を受け取って処理を実行する | 4人なら `19:00` と `20:00`、6人なら `20:00` だけを返す |

```python id=tools-find-tables
def find_tables(guests: int) -> list[str]:
    if guests > 6:
        return []
    return ["19:00", "20:00"] if guests <= 4 else ["20:00"]
```

```diff id=tools-reuse-function
-     if guests > 6:
-         return []
-     return ["19:00", "20:00"] if guests <= 4 else ["20:00"]
+     return find_tables(guests)
```

```python id=tools-context
from dataclasses import dataclass
from typing import Literal

@dataclass
class Context:
    user_id: str
    permission: Literal["none", "readonly", "readwrite"]

context: Context = Context("U1", "readonly")
```

```diff id=tools-restrict-access
- @tool(enabled=True)
+ @tool(enabled=lambda context: context.permission in ("readonly", "readwrite"))
  def tables(guests: PositiveInt) -> list[str]:
      """今夜の空席を調べる"""
      return find_tables(guests)
```

```python id=tools-call-with-context
times = tables(4, context=context, storage=storage)
print(times)  # ['19:00', '20:00']
```

```python id=tools-test-availability
from pydantic import ValidationError

assert tables(4, context=context, storage=storage) == ["19:00", "20:00"]
assert tables(6, context=context, storage=storage) == ["20:00"]
assert tables(7, context=context, storage=storage) == []
try:
    tables(0, context=context, storage=storage)
except ValidationError:
    pass
else:
    raise AssertionError("0人で照会できてしまいました")
```

```python id=tools-test-permissions
editor: Context = Context("U1", "readwrite")
denied: Context = Context("U1", "none")

assert tables(4, context=editor, storage=storage) == ["19:00", "20:00"]
try:
    tables(4, context=denied, storage=storage)
except PermissionError:
    pass
else:
    raise AssertionError("権限のない利用者が照会できてしまいました")
```

<!-- text=tools-ownership -->
引数 `enabled` で閲覧権限を確認し、関数本体で予約の所有者を確認します。キーワード専用引数 `context` にはアプリが認証した利用者の情報が入り、ツールの入力スキーマには含まれません。

```python id=tools-get-booking
from typing import TypedDict

class Booking(TypedDict):
    guests: int
    total: int

@tool(enabled=lambda context: context.permission in ("readonly", "readwrite"))
def get_booking(booking_id: str, *, context: Context) -> Booking:
    """予約 ID から人数と合計金額（ドル）を取得する"""
    if context.user_id != "U1" or booking_id != "B42":
        raise ValueError("予約が見つかりません")
    return {"guests": 2, "total": 100}
```

```python id=tools-collect-tools
tools = [tables, get_booking]
```

<!-- text=tools-register -->
変数 `tools` をクラス `Agent` や関数 `create_mcp_server()` に渡すと、複数のツールを登録できます。ここでは、チャット用のモデル `model` と、認証済みのリクエストから型 `Context` の値を返す関数 `authenticated_guest` を使います。

```python id=tools-register-tools
from agent_inside import Agent
from agent_inside.mcp import create_mcp_server

agent = Agent(model, tools=tools)
app = create_mcp_server(
    "restaurant", version="1", tools=tools,
    context=authenticated_guest, allowed_hosts=["booking.example.com"],
)
```

<!-- text=tools-context -->
- AI チャットではメソッド `agent.run()` にキーワード引数 `context` と `storage` を渡します。
- MCP では引数 `context` に指定した関数 `authenticated_guest` がリクエストごとに認証済みの利用者情報を返します。
