# モデル API リファレンス（Python）

## `model` に渡せる値

`create_openai(client)("gpt-4.1")` の戻り値を渡します。文字列はプロバイダー側のモデルを指定します。エージェントは返されたオブジェクトのメソッドを呼び出します。

| オプション | Python の型注釈 | 必要な動作 |
| --- | --- | --- |
| `model` | `object` | 提案と回答に `generate` を実装し、同じオブジェクトでレビューも行う場合は `review` も実装します。[ルーティング](#質問の難易度でモデルを切り替える)では `routine`、`reasoning`、`advanced` にモデルを割り当てた辞書を渡します。 |
| `reviewer` | `Any` | `review` を実装します。チャットアダプター、判断アダプター、[独自実装](#独自の接続)が使えます。 |

- [ファイルと型付きの回答](../python/agent.md#写真から料理を特定する)
- [リクエストのコンテキスト](context.md)

## 質問の難易度でモデルを切り替える

| 階層 | 依頼の例 |
| --- | --- |
| `routine` | 「開店は何時ですか？」 |
| `reasoning` | 「6人分のサービス料を含めると、どちらのメニューが安いですか？」 |
| `advanced` | 「アレルギーと営業時間を考慮して、予算300ドルで6人分の夕食を3日分計画してください」 |

### モデルの選び方

3階層すべてを設定すると、質問ごとに分類用の `routine` 呼び出しが1回増えます。時間がかかり、トークン予算も消費します。分類に使うのは質問文だけなので、過去の発言、ファイル、ツール、アプリの指示にある情報を見落とすことがあります。

分類結果が不正な場合や、`routine` を選んだ確信度が80%未満の場合は `reasoning` を使います。

選んだモデルが呼び出しを提案して回答します。照会が成功すれば同じモデルを使い、提案の修正が必要なら次の試行で1段階上げます。上限は `advanced` です。同じスレッドでも新しい質問では選び直します。承認、拒否、復元では分類しません。

## 接続先を切り替える

プロバイダーを比較するときは質問とツールをそろえ、モデルの接続先だけを変えます。

| プロバイダー | 接続方法 |
| --- | --- |
| OpenAI | `create_openai(client)(id)` |
| Anthropic | [互換エンドポイント](https://platform.claude.com/docs/en/api/openai-sdk) |
| Google | `create_google(gemini)(id)` |
| OpenRouter | `base_url="https://openrouter.ai/api/v1"` |
| Vercel | 設定済みの Chat Completions クライアントを使用 |
| Workers AI | [Workers AI のアカウント別エンドポイント](https://developers.cloudflare.com/workers-ai/configuration/open-ai-compatibility/) |
| LiteLLM | `chat(acompletion, model=id)` |

`create_openai(client)` は Chat Completions を使います。互換エンドポイントでは先にクライアントのベース URL と API キーを設定します。LiteLLM の `acompletion` のような単独の関数には `agent_inside.providers` から `chat` をインポートします。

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

## レビュアーを選ぶ

### SDK がレビュアーを選ぶ順序

3階層の場合、以下の `model` は `routine` を指します。履歴の圧縮も担当します。ターン中に階層が変わってもレビュアーは変わりません。

1. `Agent` に `reviewer` を渡すと、その `review` メソッドを呼びます。
2. 省略時は `model.review` を呼びます。

SDK はエージェントの作成時にレビュアーを選びます。有効な判定が返らない場合、レビュアーを切り替えずにターンを停止します。

### `reviewer` を指定する場合

既定の動作を使うには `reviewer` を省きます。変更する場合は次から選びます。

| レビュー方法 | `reviewer` の値 | 提案の評価方法 |
| --- | --- | --- |
| 別の言語モデル | `google("gemini-2.5-flash")` | モデルがレビューの指示を読んで判定を返します。 |
| 判断モデル | `google.decision_model("gemini-decision-2")` | Decisions エンドポイントが SDK の示す選択肢から1つを選びます。 |

添付ファイルがあり、利用可能なツールがある場合は、ファイル形式に対応する言語モデルを選びます。テキスト専用の判断モデルでは提案や回答の生成前にリクエストが拒否されます。3階層の場合、分類の料金はすでに発生している可能性があります。

### レビューの対象

- ツール呼び出しでは、例えば4人の依頼に6人を提案した場合、レビュアーが引数を却下できます。SDK は呼び出しを見送り、モデルに修正や聞き返しを促します。
- 生成した回答では、アクションが使える場合に未実行の変更を完了と誤って報告していないかも確認します。ターンの残り予算内で修正を求められます。アクションが利用できない場合は省略します。

レビューもターンの予算を使います。レビュアーには引数の説明と、複数ツールの照会時には他の認可済み照会の名前とフィールドが見えます。レビューを通過しても利用者の[承認](../python/approval.md)は別途必要です。

### 判断用エンドポイントへの対応

Vercel AI Gateway など OpenAI 互換の Decisions エンドポイントには `create_openai(client).decision_model(id)` を使います。キャンセルに対応するには非同期クライアントを使います。

## 独自の接続

### API キーなしでプロバイダーを試す

このオフラインの例ではプロバイダーのアカウントなしで SDK を試せます。決まった質問1つに答え、提案のレビューはすべて辞退します。

```python
from agent_inside import Agent

class Hours:
    async def generate(self, question, *, tools, system, history, output=None, files=()):
        if question != "閉店は何時ですか？" or tools or output or files:
            return None, 0
        return {"text": "20時に閉店します。"}, 0

    async def review(self, question, proposal, *, system, history, description, files=()):
        return None, 0

answer = await Agent(Hours()).run("閉店は何時ですか？", storage=storage)
assert answer.status == "completed" and answer.output == "20時に閉店します。"
```

### `generate` と `review` を実装する

| 引数 | 使用箇所 | 意味 |
| --- | --- | --- |
| `question` | 両方 | 現在の利用者の発言。 |
| `system` | 両方 | 今回の呼び出しへの指示。 |
| `history` | 両方 | 順序を保った会話とツールの結果。 |
| `files` | 両方、任意 | [添付ファイル](../python/agent.md#写真から料理を特定する)。既定は空。 |
| `tools` | `generate` | 利用できるツール定義。 |
| `output` | `generate`、任意 | 指定した回答スキーマ。通常のテキストでは省略。 |
| `proposal` | `review` | 評価する候補。 |
| `description` | `review` | レビュー用の説明。 |
| `brief`, `verdict_request` | 拡張レビュー | 対応していれば追加のコンテキストと判定指示。 |

実際に接続する場合、該当する呼び出しごとにシステム指示、質問、履歴、[ファイル](../python/agent.md#写真から料理を特定する)を転送します。非公開のアプリ情報はモデルへのリクエストに含めません。

| メソッド | 返す内容 |
| --- | --- |
| `generate` | `{"text": "..."}` または `{"calls": [{"name": "tables", "args": {"guests": 4}}]}`。渡されたツールだけを提示します。`output` があれば、そのスキーマに沿った JSON を `text` に入れます。 |
| `review` | 提案と説明に対して `system` が求める判定。レビュー失敗時は `None` を返します。提案が認められても必要な利用者の承認は省けません。 |

各戻り値と呼び出しの総トークン数を組にして返します。不明なら `None` を使います。予算指定時に必要な使用量が得られないとターンは停止します。非同期クライアントではタスクのキャンセルを伝播させます。[プロバイダーのテスト例](../../test/model.py)を参照してください。

## プロバイダーのリファレンス

プロバイダー用の関数は `agent_inside.providers` にあります。

| 呼び出し | 必要な入力 | 戻り値 |
| --- | --- | --- |
| `create_openai(client)` | 非同期 OpenAI クライアント | チャットと `decision_model(model)` に対応するプロバイダー。 |
| `create_google(client)` | 非同期 Google クライアント | チャットと `decision_model(model)` に対応するプロバイダー。 |
| `chat(create, model=...)` | Chat Completions の呼び出し用関数とモデル ID | チャットアダプター。 |
| `decision(resource, model=...)` | Decisions リソースとモデル ID | 選択式のレビュアー。 |
