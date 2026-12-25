```python id=approval-booking
from dataclasses import dataclass
from typing import Literal

@dataclass
class Booking:
    id: str
    guests: int
    total: int
    price: int

@dataclass
class Context:
    booking: Booking
    permission: Literal["none", "readonly", "readwrite"]

booking = Booking(id="B42", guests=2, total=100, price=50)
```

<!-- text=approval-quote -->
まず、変更後の料金を計算する関数 `quote()` を用意します。戻り値の辞書には次の3つのキーを含めます。

<!-- text=approval-fields -->
| キー | 役割 |
| --- | --- |
| `summary` | 確認画面に表示する変更案の概要 |
| `changes` | 利用者に提示する変更前後の人数と料金 |
| `revision` | 予約 ID と変更前後の人数と料金を組み合わせた文字列。同じ人数と料金の別の予約を区別できる |

```python id=approval-quote
def quote(booking: Booking, guests: int):
    total = guests * booking.price
    return {
        "revision": f"{booking.id}:{booking.guests}:{booking.total}:{guests}:{total}",
        "summary": f"今夜の予約 {booking.id} を変更しますか？",
        "changes": {
            "guests": {"before": booking.guests, "after": guests},
            "total": {"before": booking.total, "after": total},
        },
    }
```

```python id=approval-inspect-quote
import json

print(json.dumps(quote(booking, 4), ensure_ascii=False, indent=2))
```

```json id=approval-quote-result
{
  "revision": "B42:2:100:4:200",
  "summary": "今夜の予約 B42 を変更しますか？",
  "changes": {
    "guests": { "before": 2, "after": 4 },
    "total": { "before": 100, "after": 200 }
  }
}
```

<!-- text=approval-dialog -->
冒頭の確認画面に表示する質問はキー `summary` から、人数と合計金額はキー `changes` から取得します。

```python id=approval-update-booking
from typing import Annotated, TypedDict
from pydantic import Field
from agent_inside import memory_storage, tool

type Guests = Annotated[int, Field(ge=1, le=4)]

class Receipt(TypedDict):
    status: Literal["completed"]
    text: str

def preview(guests: Guests, *, context: Context):
    return quote(context.booking, guests)

class Conflict(TypedDict):
    status: Literal["version_conflict"]

@tool(id="booking.update", enabled=lambda context: context.permission == "readwrite", preview=preview)
def update_booking(guests: Guests, *, context: Context, revision: str, action_id: str) -> Receipt | Conflict:
    """予約人数を変更する"""
    if not action_id or context.permission != "readwrite":
        raise PermissionError("承認と変更権限が必要です")
    booking = context.booking
    current = quote(booking, guests)
    if revision != current["revision"]:
        return {"status": "version_conflict"}
    booking.guests = guests
    booking.total = current["changes"]["total"]["after"]
    return {"status": "completed", "text": f"{guests}人で予約しました。合計は{booking.total}ドルです。"}
```

<!-- text=approval-test -->
利用者が新しい料金を承認するまで予約が変更されないことを、テストで確認します。以下の `await` を含む例は非同期関数の中で実行します。

```python id=approval-test-permissions
storage = memory_storage()
reader: Context = Context(booking, "readonly")
try:
    await update_booking(4, context=reader, storage=storage)
except PermissionError:
    pass
else:
    raise AssertionError("閲覧権限だけで変更を依頼できてしまいました")
assert (booking.guests, booking.total) == (2, 100)
```

```python id=approval-propose
context: Context = Context(booking, "readwrite")
initial = await update_booking(4, context=context, storage=storage)
assert initial.status == "pending"
assert (booking.guests, booking.total) == (2, 100)
print(initial.changes)  # 合計 100ドル → 200ドル
```

```python id=approval-reprice
booking.price = 55
revised = await update_booking(
    action_id=initial.action_id, action="approve", context=context, storage=storage,
)
assert revised.status == "pending"
assert revised.action_id != initial.action_id
assert (booking.guests, booking.total) == (2, 100)
print(revised.changes)  # 合計 100ドル → 220ドル
```

```python id=approval-approve
result = await update_booking(
    action_id=revised.action_id, action="approve", context=context, storage=storage,
)
assert result.status == "executed"
assert (booking.guests, booking.total) == (4, 220)
```

```python id=approval-reject
result = await update_booking(
    action_id=revised.action_id, action="reject", context=context, storage=storage,
)
assert result.status == "rejected"
assert (booking.guests, booking.total) == (2, 100)
```

```python id=approval-form-offer
storage = memory_storage()
context: Context = Context(booking, "readwrite")
guests = 4

offer = await update_booking(guests, context=context, storage=storage)
if not offer.thread_id:
    raise ValueError("スレッドがありません")
```

```python id=approval-form-decision
if offer.status == "pending":
    if submitted_action_id != offer.action_id or not isinstance(approved, bool):
        raise ValueError("現在の変更案を確認してください")
    decision = await update_booking(
        action_id=offer.action_id, action="approve" if approved else "reject",
        context=context, storage=storage,
    )
    if decision.status == "pending":
        offer = decision
    print(decision.status)
```

```python id=approval-chat-agent
from openai import AsyncOpenAI
from agent_inside import Agent
from agent_inside.providers import create_openai

storage = memory_storage()
context: Context = Context(booking, "readwrite")
client = AsyncOpenAI()
model = create_openai(client)("gpt-4.1")
agent = Agent(model, tools=[update_booking], version="booking-v1")
chat_result = await agent.run("予約を4人に変更してください。", context=context, storage=storage)
```

```python id=approval-chat-decide
async def decide(result, confirm_booking_change):
    while result.status == "pending":
        approved = await confirm_booking_change(result)
        if not isinstance(approved, bool):
            break
        result = await agent.run(
            action_id=result.action_id, action="approve" if approved else "reject",
            context=context, storage=storage,
        )
    return result
```

```python id=approval-chat-result
try:
    chat_decision = await decide(chat_result, confirm_booking_change)
    if chat_decision.status == "executed":
        print(chat_decision.output)
finally:
    await client.close()
```

```python id=approval-mcp-server
from agent_inside.mcp import create_mcp_server

version = "booking-v1"

def create_booking_server(storage_for, approve, authenticated_guest):
    return create_mcp_server(
        "restaurant", version=version, tools=[update_booking],
        storage=storage_for, approve=approve,
        context=authenticated_guest, allowed_hosts=["booking.example.com"],
    )
```

<!-- text=approval-server -->
関数 `create_booking_server()` にこの2つの関数と、認証済みのリクエストから型 `Context` の値を返す関数 `authenticated_guest` を渡します。関数 `approve` はキーワード引数 `offer` と `context` を受け取ります。

```python id=approval-mcp-review
async def review_booking(thread_id: str, context: Context, storage_for, confirm_offer):
    access = {"context": context, "storage": storage_for(context), "version": version}
    result = await update_booking.restore(thread_id, **access)
    while result.status == "pending":
        approved = await confirm_offer(result)
        if not isinstance(approved, bool):
            break
        result = await update_booking(
            action_id=result.action_id, action="approve" if approved else "reject", **access,
        )
    return result
```

```python id=approval-edit
if offer.status == "pending":
    discarded = await update_booking(
        action_id=offer.action_id, action="reject", context=context, storage=storage,
    )
    if discarded.status != "rejected":
        raise RuntimeError("元のスレッドを復元してください")
    offer = await update_booking(edited_guests, context=context, storage=storage)
    if not offer.thread_id:
        raise ValueError("スレッドがありません")
```

```python id=approval-restore
pending_offer = await update_booking.restore(thread_id, context=context, storage=storage)
if pending_offer.status == "pending":
    print(pending_offer.summary, pending_offer.changes)
```

```diff id=approval-timeout
- offer = await update_booking(guests, context=context, storage=storage)
+ offer = await update_booking(guests, context=context, storage=storage, approval_timeout_ms=5 * 60 * 1000)
```

<!-- text=approval-receipt -->
利用者に表示する確認文は、関数本体が返す辞書のキー `text` に設定し、キー `status` に `completed` を指定します。両方を出力スキーマに含めます。確認文は会話にも残るため、非公開の情報を含めないでください。

```python id=approval-recover
saved = await update_booking.restore(thread_id, context=context, storage=storage)
print(saved.status)
```

<!-- text=approval-expiry -->
変更案が期限切れになると、メソッド `update_booking.restore()` が返す結果の属性 `status` が `None` になることがあります。実行結果が確認できない場合は、[元の操作を調べます](../../docs/python/approval.md#結果が不明な操作を確認する)。

<!-- text=approval-summary -->
関数 `update_booking` にプレビューと更新処理をまとめたことで、フォーム、AI チャット、MCP サーバーのどこから予約を変更しても、同じ方法で料金を計算し、承認された条件を確認できるようになりました。
