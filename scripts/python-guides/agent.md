```python id=agent-create-agent
from openai import AsyncOpenAI
from agent_inside import Agent
from agent_inside.providers import create_openai

client = AsyncOpenAI()
model = create_openai(client)("gpt-4.1")
agent = Agent(model, tools=[tables])
```

```python id=agent-conversation
messages = ["今夜、4人で座れますか？", "6人なら？"]
thread_id: str | None = None

for message in messages:
    reply = await agent.run(message, storage=storage, thread_id=thread_id)
    thread_id = reply.thread_id
    if reply.status == "completed":
        print(reply.output)
```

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

```python id=agent-reviewer
reviewed = Agent(model, reviewer=gemini, tools=[tables])
```

```python id=agent-logger
import logging

logging.basicConfig(level=logging.INFO)
traced = Agent(model, tools=[tables], logger=logging.getLogger("agent"))
await traced.run("今夜、4人で座れますか？", storage=storage)
```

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
