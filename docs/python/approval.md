# 承認（Python）

> **今夜の予約 B42 を変更しますか？**
>
> - **人数**　2人 → 4人
> - **合計**　100ドル → 200ドル
>
> **承認** または **拒否**

承認前に合計が220ドルに上がると、Agent Inside は再度確認を求めます。利用者が新しい料金に同意するまで予約は2人のままです。

[API キーなしで料金変更を試す](https://docs.rdlabo.dev/projects/agent-inside/playground/?demo=restaurant&scenario=reapproval&sdk=py)

## アクションを定義する

### 変更内容をプレビューする

1人50ドルで2人分の予約 B42 を使って試します。同じ人数と料金の別の予約を区別できるように、非公開の `revision` に予約 ID と変更前後の人数、料金を含めます。

```python
from typing import Annotated, Literal, TypedDict
from pydantic import Field
from agent_inside import memory_storage, tool

class Booking:
    def __init__(self, booking_id: str):
        self.id = booking_id

    can_change = True
    guests = 2
    total = 100
    price = 50
    writes = 0

    def quote(self, guests):
        total = guests * self.price
        return {
            "revision": f"{self.id}:{self.guests}:{self.total}:{guests}:{total}",
            "summary": f"今夜の予約 {self.id} を変更しますか？",
            "changes": {
                "guests": {"before": self.guests, "after": guests},
                "total": {"before": self.total, "after": total},
            },
        }

    def change(self, guests, revision, action_id):
        if not action_id or not self.can_change:
            raise PermissionError
        if revision != self.quote(guests)["revision"]:
            return {"status": "version_conflict"}
        self.guests = guests
        self.total = guests * self.price
        self.writes += 1
        return {"status": "completed", "text": f"{guests}人で予約しました。合計は{self.total}ドルです。"}
```

### 承認された変更を反映する

見積もりを `preview` に、書き込みをハンドラーに接続します。呼び出し元から受け取るのは人数だけです。予約はサーバーが選びます。

```python
type Guests = Annotated[int, Field(ge=1, le=4)]

class Receipt(TypedDict):
    status: Literal["completed"]
    text: str

def preview(guests: Guests, *, context):
    return context.quote(guests)

@tool(id="booking.update", enabled=lambda booking: booking.can_change, preview=preview)
def update_booking(guests: Guests, *, context, revision, action_id) -> Receipt:
    """予約人数を変更する"""
    return context.change(guests, revision, action_id)
```

## 変更案を表示して判断を受け取る

### 料金が変わったら再度確認する

テストで2回のクリックを再現します。最初の変更案を表示した後に料金を上げます。

```python
# 非同期テスト内
context = Booking("B42")
storage = memory_storage()
initial = await update_booking(4, context=context, storage=storage)
assert initial.status == "pending"
print(initial.changes)  # 合計 100ドル → 200ドル

context.price = 55
revised = await update_booking(
    action_id=initial.action_id, action="approve", context=context, storage=storage,
)
assert revised.status == "pending"
assert revised.action_id != initial.action_id
assert context.writes == 0
print(revised.changes)  # 合計 100ドル → 220ドル
```

### 承認または拒否する

最初の承認は無効になります。利用者が220ドルに同意して初めて予約を変更できます。

```python
result = await update_booking(
    action_id=revised.action_id, action="approve", context=context, storage=storage,
)
assert result.status == "executed"
assert context.writes == 1
assert context.total == 220
```

新しい予約で2回目の判断を `reject` に変え、再度テストします。結果が `rejected`、書き込みが0回、合計が元の100ドルのままであることを確認します。

## アプリでアクションを使う

メモリ上の予約を実際のサービスに置き換え、[永続ストレージ](storage.md#保存形式を選ぶ)を使います。リクエストごとに認証済みのコンテキストを作り直し、利用者のストレージを選びます。

### 確認ダイアログを作る

開く前にスレッド ID と表示対象のアクション ID を利用者のセッションに保存します。予約、変更点、警告、有効期限を表示します。ダイアログを閉じても変更案は承認待ちのままです。

### フォームで承認を求める

確認ボタンを押したら編集後の人数だけを渡します。判断のオプションはサーバーで構築します。モデルの出力やリクエスト本文をそのままオプションに渡してはいけません。

```python
offer = await update_booking(guests, context=context, storage=storage)
if not offer.thread_id:
    raise ValueError("スレッドがありません")
```

送信時は利用者のセッションから保存した `offer` を読み出します。表示中のアクション ID と `approved` はフォームから読み取ります。再び承認待ちになったら、新しい変更案を保存して表示します。

```python
if offer.status == "pending":
    if submitted_action_id != offer.action_id or not isinstance(approved, bool):
        raise ValueError("現在の変更案を確認してください")
    decision = await update_booking(
        action_id=offer.action_id, action="approve" if approved else "reject",
        context=context, storage=storage,
    )
    print(decision.status)
```

[既存のフォームで変更案を作成する](../reference/python-approval.md#既存のフォームで変更案を作成する)

### 利用者が変更案を編集できるようにする

フォームから `edited_guests` を読み取ります。新しい人数を提案する前に古い変更案を拒否します。チャットで伝えるだけでは承認待ちのままです。

```python
if offer.status == "pending":
    discarded = await update_booking(action_id=offer.action_id, action="reject", context=context, storage=storage)
    if discarded.status != "rejected":
        raise RuntimeError("元のスレッドを復元してください")
    offer = await update_booking(edited_guests, context=context, storage=storage)
    if not offer.thread_id:
        raise ValueError("スレッドがありません")
```

拒否に失敗した場合や結果が不明な場合は処理を止め、元のスレッドを復元します。新しい提案の後に認可済みセッション内のスレッド ID を差し替え、新しい変更案を表示します。次の判断にはその変更案の ID を使います。

### 承認待ちの変更案を復元する

ページを再読み込みしたら保存済みのスレッド ID と最新の権限を使います。`storage` は同じ利用者と予約に限定します。

```python
saved = await update_booking.restore(thread_id, context=context, storage=storage)
```

`pending` なら保存済みの変更案でダイアログを開き直します。変更案がなければ次の提案前に予約を確認します。

### 承認の有効期間を設定する

変更案の有効期間は既定で15分です。5分にするには最初の提案時に `approval_timeout_ms=5 * 60 * 1000` を渡します。復元しても期限は変わりません。

### チャットで承認を求める

[エージェント](agent.md#チャットを作る)で使ったモデルを使います。リクエスト間でバージョンとツール名を維持します。

```python
from agent_inside import Agent

agent = Agent(model, tools=[update_booking], version="booking-v1")
chat_result = await agent.run("予約を4人に変更してください。", context=context, storage=storage)
```

変更案は判断する本人だけに表示します。料金の質問にも答えるには、アクションと同じ料金規則を使う照会を別途登録します。

#### 確定または拒否する

ダイアログ（`confirm_booking_change`）は明示的な判断に対して真偽値を返し、閉じただけなら `None` を返します。変更案が新しくなるたびに判断を求めます。

```python
decision_result = chat_result
while decision_result.status == "pending":
    approved = await confirm_booking_change(decision_result)
    if not isinstance(approved, bool):
        break
    decision_result = await agent.run(
        action_id=decision_result.action_id, action="approve" if approved else "reject",
        context=context, storage=storage,
    )
```

料金が変わると次のプレビューには新しいアクション ID が付きます。以前の判断を再利用してはいけません。保存を確認できるのは `decision_result.status == "executed"` の場合だけです。

### MCP で承認を求める

ホストのストレージファクトリーと確認ダイアログを渡します。ファクトリーは認証済みの利用者と予約に対応するストレージを選びます。

```python
from agent_inside.mcp import create_mcp_server

version = "booking-v1"
app = create_mcp_server(
    "venue",
    tools=[update_booking],
    version=version,
    storage=storage_for,
    approve=confirm_booking_change,
    context=authenticated_guest,
    allowed_hosts=["example.org"],
)
```

`authenticated_guest` で予約サービスを取得します。コールバックは `offer` と `context` をキーワード引数で受け取ります。ツール ID、バージョン、スレッド ID、アクション ID を記録します。真偽値を返すのは利用者の判断後だけです。

MCP ではリクエストごとに1回確認します。合計が変わるとクライアントにはツールエラーが返ります。[ホストで新しい変更案を開き直します](../examples/python-mcp.md#応答を受け取れなかった場合)。

## 変更を安全に保存する

### 権限と条件を確認する

予約サービスで予約と料金の行を同じトランザクション内でロックします。版には予約の識別情報、空席状況、手数料など重要な条件をすべて反映します。更新前に利用者の権限、人数、空席状況、承認済みの版を再確認します。版が変わり何も書き込んでいなければ `{"status": "version_conflict"}` を返します。SDK は `not_executed` を返します。

### 二重書き込みを防ぐ

SDK は実行前にストレージで承認済みアクションの処理権を確保します。サービスでも認可範囲内でアクション ID の一意性を保証します。この確認は予約の更新と同じトランザクションで行います。

### レシートを保存する

予約の変更とレシートを一緒にコミットします。例えば PostgreSQL では、同じトランザクション内で予約を変更する前に一意のキーを確保します。

```sql
INSERT INTO booking_changes (scope_id, action_id, booking_id)
VALUES ($1, $2, $3)
ON CONFLICT (scope_id, action_id) DO NOTHING
RETURNING action_id;
```

行が返らなければ認可範囲と予約に対応する既存のレシートを読み、終了します。行が返れば予約を更新し、レシートの内容を埋めてコミットします。失敗時はキーの確保もロールバックします。

SDK の[スレッド保存](storage.md#保存ごとに変わる内容)は業務トランザクションと分けます。

## 切断後に復旧する

### 応答が届かなかった場合

再試行の前に元のスレッドを復元します。チャットには `agent.restore`、フォームと MCP には `update_booking.restore` を使います。MCP ではサーバーのバージョンを渡します。承認待ちの変更案は権限のある利用者だけに再表示します。

### 確定した変更を表示する

書き込みを確認できるのは `executed` だけです。レシートはチャットと分けて表示し、予約を再読み込みします。再読み込みに失敗したら読み込みだけを再試行します。

### 結果が不明な操作を確認する

`outcome_unknown` なら保存したアクション ID でサービスを照会します。レシートがなくても書き込まれた可能性があります。[結果を確認](../reference/errors.md#実行結果が不明な場合)できるまで変更を保留します。

[プレビューのフィールドと判断のオプション](../reference/python-approval.md)
