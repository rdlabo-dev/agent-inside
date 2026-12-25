# エージェント（Python）

## チャットを作る

レストランの[空席照会 `tables`](tools.md#既存の照会をツールにする) を使います。`openai` をインストールし、サーバーに `OPENAI_API_KEY` を設定します。外部のモデルを呼び出すと料金が発生することがあります。

```python
from openai import AsyncOpenAI
from agent_inside import Agent, memory_storage
from agent_inside.providers import create_openai

# アプリの非同期ハンドラー内
async with AsyncOpenAI() as client:
    storage = memory_storage()
    model = create_openai(client)("gpt-4.1")
    agent = Agent(model, tools=[tables])
    reply = await agent.run("今夜、4人で座れますか？", storage=storage)
    if reply.status == "completed":
        print(reply.output)
```

> 19時と20時に空席があります。

以降の呼び出しは非同期ハンドラー内でクライアントを開いているブロックに記述します。

## アプリに組み込む

### 指示と画面の情報を渡す

利用者は西店を選び、人数を4人に設定しています。今回のターンだけで使う選択内容は `ephemeral` に、アプリの規則は `instructions` に渡します。

```python
answer = await agent.run(
    "この店で空席があるのは何時ですか？",
    storage=storage,
    instructions="24時間表記を使ってください。",
    ephemeral={"venue": "西店", "guests": 4},
)
if answer.status == "completed":
    print(answer.output)
```

> 西店では19:00と20:00に4名様のお席をご用意できます。

どちらのフィールドもモデルに見えます。権限とデータベース接続は[ツールのコンテキスト](tools.md#コンテキストとアクセス制御)に入れます。サービス側で照会先を許可された店舗に限定します。

### 写真から料理を特定する

アプリでアップロードを検証し、送るファイル形式に対応したモデルとレビュアーを選びます。まず利用者がアップロードした JPEG のバイト列を使います。

```python
photo = {"media_type": "image/jpeg", "data": photo_bytes}
description = await agent.run("これは何という料理ですか？", storage=storage, files=[photo])
if description.status == "completed":
    print(description.output)
```

### 写真とメニューを添付する

写真とメニューを照合するため、両ファイルを同じターンで送ります。別のターンでも必要なら再度添付します。

```python
# menu_pdf は PDF のバイト列
files = [photo, {"media_type": "application/pdf", "data": menu_pdf, "filename": "menu.pdf"}]
match = await agent.run("写真と一致するメニューはどれですか？", storage=storage, files=files)
```

### 型付きの回答を受け取る

メニューの選択画面で使う場合は、直前の呼び出しを料理名または該当なしを返す処理に置き換えます。

```python
from pydantic import BaseModel, ConfigDict

class MenuMatch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    dish_name: str | None

dish = await agent.run(
    "写真の料理はメニューのどれですか？ 該当しなければ名前に null を返してください。",
    files=files,
    output=MenuMatch,
    storage=storage,
)
if dish.status == "completed" and isinstance(dish.output, MenuMatch):
    print(dish.output.dish_name or "該当なし")
```

一致すれば、例えば `マルゲリータ` と表示されます。通常のテキストで回答を受け取るには `output` を、テキストの質問に型付きで答えるには `files` を省きます。

## HTTP でチャットを提供する

### 認証付きルートを追加する

呼び出し元を認証し、CSRF 対策と対象スレッドのアクセス権確認を行います。ASGI の POST ルートで呼び出し元のコンテキストと範囲を限定したストレージを渡します。

```python
await agent.handle(scope, receive, send, context=context, storage=storage)
```

### 質問を送る

`POST /chat` に[ブラウザーから2つの質問を送ります](../examples/http.md#質問する)。2回目は最初の応答の `threadId` を付けます。「6人なら？」に20:00だけが返ることを確認します。新しい会話を始めるには ID を省きます。

### 進捗を表示する

`Accept: text/event-stream` を送ります。各 `progress` イベントを表示し、最後に `result` または `error` を処理します。進捗は処理段階ごとに届きます。回答は最後のイベントにまとめて入ります。

```text
event: progress
data: "generate"

event: result
data: {"status":"completed","output":"20時に空席があります。"}
```

[HTTP リクエスト、イベント、制限](../reference/http.md)

## モデルを選ぶ

### プロバイダーを切り替える

`tables` はそのままで接続先を変更します。Google の場合は `google-genai` をインストールし、`GEMINI_API_KEY` を設定します。

```python
from google import genai
from agent_inside.providers import create_google

async with genai.Client().aio as google_client:
    gemini = create_google(google_client)("gemini-2.5-flash")
    alternate = Agent(gemini, tools=[tables])
    answer = await alternate.run("今夜、4人で座れますか？", storage=storage)
```

### 質問の難易度でモデルを切り替える

日常的な照会には小型モデルを、複雑な依頼にはより高性能なモデルを使います。3階層すべてを指定するとルーティングが有効になります。

```python
openai = create_openai(client)
routed = Agent({
    "routine": openai("gpt-4.1-nano"),
    "reasoning": openai("gpt-4.1-mini"),
    "advanced": openai("gpt-4.1"),
}, tools=[tables])
```

### レビュアーを選ぶ

4人の依頼にモデルが6人を提案した場合、レビュアーは実行前に却下できます。OpenAI の提案を Google に確認させるには、両方のクライアントを開いた状態でこのエージェントを作成・実行します。

```python
reviewed = Agent(model, reviewer=gemini, tools=[tables])
```

[プロバイダー、ルーティング、レビュー](../reference/python-models.md)

## 実行を管理する

### 呼び出しとトークン使用量を記録する

ロガーはツール呼び出し、レビューの判断、報告されたトークン使用量を記録します。モデル呼び出しごとの `tokens` とターン全体の `totalTokens` を確認します。ここでは予算を4,000トークン、タイムアウトを15秒に設定します。

```python
import asyncio
import logging

traced = Agent(model, tools=[tables], logger=logging.getLogger("agent"))
async with asyncio.timeout(15):
    reply_with_budget = await traced.run(
        "今夜、4人で座れますか？", storage=storage, token_budget=4000,
    )
```

例えば初回の生成で320トークン、レビューと2回目の生成を含むターン全体で790トークンを使った場合、ログには次のように記録されます。

```json
[{"event":"generate","tokens":320},{"event":"turn","operation":"run","totalTokens":790}]
```

1回の応答で残りの予算を超えることがあります。SDK は次の呼び出しの前に使用量を確認します。

### リクエストをキャンセルする

利用者がキャンセルしたら、`agent.run` を実行中のタスクをキャンセルし、`asyncio.CancelledError` を伝播させます。書き込みを開始していたら再試行前に[元の操作を確認](approval.md#応答が届かなかった場合)します。

### 停止したターンに対処する

追加質問には元のスレッド ID を使います。別のリクエストで会話が更新されていれば、保存済みの履歴を再読み込みしてから利用者に続きを促します。

```python
from agent_inside import AgentError

if reply.thread_id:
    try:
        next_reply = await agent.run("6人なら？", storage=storage, thread_id=reply.thread_id)
        if next_reply.status == "completed":
            print(next_reply.output)
    except AgentError as error:
        if error.reason == "thread_conflict":
            saved = await agent.restore(reply.thread_id, storage=storage)
            print(saved.history)
        elif error.reason == "limit":
            print(error.limit_reason)
        else:
            raise
```

`request_size` なら入力を短くします。`token_budget` なら予算の変更前に使用量を確認します。復元にも失敗したら利用者の権限範囲とスレッド ID を確認して再試行します。

- [エージェント API](../reference/python-agent.md)
- [停止理由](../reference/errors.md#ターンが停止した場合)
- [ログのフィールド](../reference/logging.md)
