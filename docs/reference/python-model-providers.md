# モデルプロバイダー（Python）

クラス `Agent` の引数 `model` にはプロバイダーが返すモデルを、引数 `reviewer` には必要に応じてレビュー用のオブジェクトを渡します。[モデルの要件とレビュアーの選択順序](python-models.md)は Core の仕様を参照してください。

## プロバイダーを作成する

プロバイダー用の関数は `agent_inside.providers` にあります。

| 呼び出し | 必要な入力 | 戻り値 |
| --- | --- | --- |
| `create_openai(client)` | 非同期 OpenAI クライアント | チャットと `decision_model(model)` に対応するプロバイダー。 |
| `create_google(client)` | 非同期 Google クライアント | チャットと `decision_model(model)` に対応するプロバイダー。 |
| `chat(create, model=...)` | Chat Completions の呼び出し用関数とモデル ID | チャットアダプター。 |
| `decision(resource, model=...)` | Decisions リソースとモデル ID | 選択式のレビュアー。 |

## 接続先を切り替える

表の `id` には接続先で使うモデル ID を指定します。

| プロバイダー | 接続方法 |
| --- | --- |
| OpenAI | `create_openai(client)(id)` |
| Anthropic | [互換エンドポイント](https://platform.claude.com/docs/en/api/openai-sdk) |
| Google | `create_google(gemini)(id)` |
| OpenRouter | `base_url="https://openrouter.ai/api/v1"` |
| Vercel | 設定済みの Chat Completions クライアントを使用 |
| Workers AI | [Workers AI のアカウント別エンドポイント](https://developers.cloudflare.com/workers-ai/configuration/open-ai-compatibility/) |
| LiteLLM | `chat(acompletion, model=id)` |

関数 `create_openai(client)` は Chat Completions を使います。互換エンドポイントでは先にクライアントのベース URL と API キーを設定します。

同じアダプターを別の Chat Completions サービスに接続するには、クライアントの作成時に API のルート URL を渡します。

```python
import os
from openai import AsyncOpenAI
from agent_inside.providers import create_openai

client = AsyncOpenAI(base_url=os.environ["CHAT_BASE_URL"], api_key=os.environ["CHAT_API_KEY"])
model = create_openai(client)(os.environ["CHAT_MODEL"])
```

使用後はクライアントを閉じます。

### エンドポイントの対応状況を確認する

接続先で関数呼び出しとレビューの応答を検証します。型付き回答には JSON Schema への対応も必要です。ファイル形式、使用量、キャンセルも接続先ごとに確認します。チャット互換でも Decisions エンドポイントがあるとは限りません。

[トランスポートのテスト](../../test/providers.py)では公式 SDK とローカルの応答を使います。

## 判断用エンドポイントへの対応

Vercel AI Gateway など OpenAI 互換の Decisions エンドポイントには `create_openai(client).decision_model(id)` を使います。キャンセルに対応するには非同期クライアントを使います。

## 独自の接続

### API キーなしでプロバイダーを試す

このオフラインの例ではプロバイダーのアカウントなしで SDK を試せます。決まった質問1つに答え、提案のレビューはすべて辞退します。

```python
from agent_inside import Agent, memory_storage

class Hours:
    async def generate(self, question, *, tools, system, history, output=None, files=()):
        if question != "閉店は何時ですか？" or tools or output or files:
            return None, 0
        return {"text": "20時に閉店します。"}, 0

    async def review(self, question, proposal, *, system, history, description, files=()):
        return None, 0

storage = memory_storage()
answer = await Agent(Hours()).run("閉店は何時ですか？", storage=storage)
assert answer.status == "completed" and answer.output == "20時に閉店します。"
```

### `generate` と `review` を実装する

| 引数 | 使用箇所 | 意味 |
| --- | --- | --- |
| `question` | 両方 | 現在の利用者の発言。 |
| `system` | 両方 | 今回の呼び出しへの指示。 |
| `history` | 両方 | 順序を保った会話とツールの結果。 |
| `files` | 両方、任意 | [添付ファイル](../python/agent.md#画像や-pdf-を添付する)。既定は空。 |
| `tools` | `generate` | 利用できるツール定義。 |
| `output` | `generate`、任意 | 指定した回答スキーマ。通常のテキストでは省略。 |
| `proposal` | `review` | 評価する候補。 |
| `description` | `review` | レビュー用の説明。 |
| `brief`, `verdict_request` | 拡張レビュー | 対応していれば追加のコンテキストと判定指示。 |

実際に接続する場合、該当する呼び出しごとにシステム指示、質問、履歴、[ファイル](../python/agent.md#画像や-pdf-を添付する)を転送します。非公開のアプリ情報はモデルへのリクエストに含めません。

| メソッド | 返す内容 |
| --- | --- |
| `generate` | `{"text": "..."}` または `{"calls": [{"name": "tables", "args": {"guests": 4}}]}`。渡されたツールだけを提示します。`output` があれば、そのスキーマに沿った JSON を `text` に入れます。 |
| `review` | 提案と説明に対して `system` が求める判定。レビュー失敗時は `None` を返します。提案が認められても必要な利用者の承認は省けません。 |

各戻り値と呼び出しの総トークン数を組にして返します。不明なら `None` を使います。予算指定時に必要な使用量が得られないとターンは停止します。非同期クライアントではタスクのキャンセルを伝播させます。[プロバイダーのテスト例](../../test/model.py)を参照してください。
