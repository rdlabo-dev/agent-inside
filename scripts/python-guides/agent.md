```python id=agent-create-agent
from openai import AsyncOpenAI
from agent_inside import Agent
from agent_inside.providers import create_openai

client = AsyncOpenAI()
model = create_openai(client)("gpt-4.1")
agent = Agent(model, tools=[tables])
```

<!-- text=agent-async -->
以降の `await` を含む例はアプリの非同期ハンドラー内で実行します。クライアントの利用が終わったら `await client.close()` で接続を閉じます。
ここでは、クラス `Agent` に渡す各引数の役割と、エージェントの実行方法や会話の継続方法について解説します。

<!-- text=agent-options -->
| 引数 | 役割 | この例での使い方 |
| --- | --- | --- |
| `model` | ツールの呼び出しを提案し、結果をもとに回答を生成する | 関数 `create_openai()` で用意したモデルを指定する |
| `tools` | エージェントが呼び出せるツールを登録する | 空席を照会する関数 `tables` を登録する |
| `reviewer` | モデルの提案が依頼に合っているか確認するモデルを指定する | 省略すると、ここでは回答を生成するモデルが確認も担当する |
| `version` | 保存済みの操作を再開するときに、ツールの仕様が一致するか確認する | 照会だけなので省略する。[予約変更](../../docs/python/approval.md#チャットで承認を求める) を扱う場合は指定する |
| `logger` | モデルやツールの呼び出しを記録する | 必要に応じて[ログを有効にする](../../docs/python/agent.md#呼び出しとトークン使用量を記録する) |

```python id=agent-conversation
messages = ["今夜、4人で座れますか？", "6人なら？"]
thread_id: str | None = None

for message in messages:
    reply = await agent.run(message, storage=storage, thread_id=thread_id)
    thread_id = reply.thread_id
    if reply.status == "completed":
        print(reply.output)
```

<!-- text=agent-run-options -->
| メソッド `agent.run()` に渡す引数 | この例で渡す値 |
| --- | --- |
| `storage` | 会話の保存先。2回の呼び出しで同じものを使う |
| `thread_id` | 初回は `None`、2回目は最初の回答で受け取ったスレッド ID |

```diff id=agent-progress
-     reply = await agent.run(message, storage=storage, thread_id=thread_id)
+     reply = await agent.run(
+         message, storage=storage, thread_id=thread_id,
+         on_progress=lambda stage: print(message, stage),
+     )
```

```python id=agent-restore
if thread_id:
    saved = await agent.restore(thread_id, storage=storage)
    for message in saved.history:
        speaker = "利用者" if message["role"] == "user" else "エージェント"
        print(speaker, message["content"])
```

```python id=agent-get-booking
from dataclasses import dataclass
from typing import Literal

@dataclass
class Context:
    user_id: str
    permission: Literal["none", "readonly", "readwrite"]

context: Context = Context("U1", "readonly")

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

```python id=agent-booking-agent
booking_agent = Agent(model, tools=[tables, get_booking])
booking_reply = await booking_agent.run("予約 B42 は何人ですか？", context=context, storage=storage)
if booking_reply.status == "completed":
    print(booking_reply.output)
```

<!-- text=agent-hints -->
| 引数 | 役割 | 予約画面での例 |
| --- | --- | --- |
| [`context`](../../docs/python/tools.md#2-キーワード引数-context-を使ってアプリの情報を渡す) | アプリが確定した値をツールに渡す | 画面で確定した4人で空席を調べる |
| `instructions` | 判断のルールをモデルに伝える | 人数の増減は画面で選択中の人数を基準にする |
| `ephemeral` | エージェントが今回の質問を判断するための情報をモデルに渡す | 選択中の4人をもとに「あと2人増えたら？」の人数を求める |

```python id=agent-instructions
instructions = (
    "人数の増減は、予約画面で選択中の人数を基準にしてください。"
    "照会する人数が分からない場合は、利用者に尋ねてください。"
)
answer = await agent.run("今夜は何時に座れますか？", storage=storage, instructions=instructions)
if answer.status == "completed":
    print(answer.output)
```

```python id=agent-ephemeral
selected = await agent.run(
    "今夜、あと2人増えたら何時に座れますか？",
    storage=storage, instructions=instructions, ephemeral={"guests": 4},
)
if selected.status == "completed":
    print(selected.output)
```

```python id=agent-prior
seeded = await agent.run(
    "6人なら？", storage=storage,
    prior=[("今夜、4人で座れますか？", "19時と20時に空席があります。")],
)
if seeded.status == "completed":
    print(seeded.output)
```

```python id=agent-attachments
from agent_inside import Attachment

files: list[Attachment] = [
    {"media_type": "image/jpeg", "data": photo_bytes},
    {"media_type": "application/pdf", "data": menu_pdf, "filename": "menu.pdf"},
]
match = await agent.run("写真と一致するメニューはどれですか？", storage=storage, files=files)
if match.status == "completed":
    print(match.output)
```

```python id=agent-structured-output
from pydantic import BaseModel, ConfigDict

class MenuMatch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    dish_name: str | None

dish = await agent.run(
    "写真の料理はメニューのどれですか？ 該当しなければ名前に null を返してください。",
    files=files, output=MenuMatch, storage=storage,
)
if dish.status == "completed" and isinstance(dish.output, MenuMatch):
    print(dish.output.dish_name or "該当なし")
```

```python id=agent-provider
from google import genai
from agent_inside.providers import create_google

google_client = genai.Client().aio
gemini = create_google(google_client)("gemini-2.5-flash")
alternate = Agent(gemini, tools=[tables])
answer = await alternate.run("今夜、4人で座れますか？", storage=storage)
```

```python id=agent-routing
openai = create_openai(client)
routed = Agent({
    "routine": openai("gpt-4.1-nano"),
    "reasoning": openai("gpt-4.1-mini"),
    "advanced": openai("gpt-4.1"),
}, tools=[tables, get_booking])

await routed.run(
    "予約 B42 の人数に2人追加すると、今夜は何時に座れますか？",
    context=context, storage=storage,
)
```

<!-- text=agent-review -->
4人の依頼にモデルが6人を提案した場合、レビュアーは実行前に却下できます。OpenAI の提案を Google に確認させるには先ほど作成した Google のモデル `gemini` を使います。レビューも含めて使い終えたら、`await google_client.aclose()` で接続を閉じます。

```python id=agent-reviewer
reviewed = Agent(model, reviewer=gemini, tools=[tables])
```

<!-- text=agent-logging -->
クラス `Agent` の引数 `logger` に、呼び出しの記録に使うロガーを渡します。ターン全体のログに加えて、モデルの呼び出しごとの `generate` イベントも確認するため、ログレベルを `DEBUG` に設定します。

```python id=agent-logger
import logging

logging.basicConfig()
logger = logging.getLogger("agent")
logger.setLevel(logging.DEBUG)
traced = Agent(model, tools=[tables], logger=logger)
await traced.run("今夜、4人で座れますか？", storage=storage)
```

<!-- text=agent-log-record -->
例えば初回の生成で320トークン、レビューと2回目の生成を含むターン全体で790トークンを使った場合、ログレコードの属性 `agent_inside` から次の値を読み取れます。

```python id=agent-token-budget
limited = await agent.run("今夜、4人で座れますか？", storage=storage, token_budget=4000)
```

```python id=agent-timeout
import asyncio

try:
    async with asyncio.timeout(15):
        reply = await agent.run("今夜、4人で座れますか？", storage=storage)
        if reply.status == "completed":
            print(reply.output)
except TimeoutError:
    print("回答の待ち時間を超えました。")
```

<!-- text=agent-timeout -->
関数 `asyncio.timeout()` に秒数を指定します。タイムアウトが発生すると、`async with` の外で例外 `TimeoutError` を受け取れます。

```python id=agent-cancel
import asyncio

pending = asyncio.create_task(agent.run("今夜、4人で座れますか？", storage=storage))

# 利用者がキャンセルしたとき
pending.cancel()
try:
    reply = await pending
    if reply.status == "completed":
        print(reply.output)
except asyncio.CancelledError:
    print("空席の照会を中断しました。")
    raise
```

<!-- text=agent-cancel -->
メソッド `pending.cancel()` でタスクの中断を要求します。`await pending` で受け取った例外 `asyncio.CancelledError` は、後処理を終えたら再送出します。

```python id=agent-errors
from agent_inside import AgentError

for message in messages:
    try:
        reply = await agent.run(message, storage=storage, thread_id=thread_id)
        thread_id = reply.thread_id
        if reply.status == "completed":
            print(reply.output)
    except AgentError as error:
        if error.reason == "thread_conflict" and thread_id:
            saved = await agent.restore(thread_id, storage=storage)
            print(saved.history)
        elif error.reason == "limit":
            print(error.limit_reason)
        else:
            raise
        break
```
