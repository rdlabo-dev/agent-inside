# モデル API リファレンス（TypeScript）

## `model` に渡せる値

関数 `createAgent()` のプロパティ `model` に、プロバイダーが返すモデルを指定します。例えば `openai('gpt-4.1')` の場合、モデル名を受け取るのは関数 `openai()` です。エージェントは戻り値のメソッド `doGenerate()` を呼び出します。

| プロパティ | 指定できる型 |
| --- | --- |
| `model` | `@ai-sdk/provider` の `LanguageModelV4` または `Pick<LanguageModelV4, 'doGenerate'>` の実装。どちらも `reviewer?: DecisionProvider` を含められます。[ルーティング](#質問の難易度でモデルを切り替える)では `{ routine, reasoning, advanced }` の各キーに1つずつ指定します。 |
| `reviewer` | 言語モデル、AI SDK の `Experimental_DecisionModelV4`、または `@agent-inside/core` の [`DecisionProvider`](#独自の判断プロバイダー) 関数。 |

- [ファイルと型付きの回答](../typescript/agent.md#画像や-pdf-を添付する)
- [リクエストのコンテキスト](context.md)

## 質問の難易度でモデルを切り替える

プロパティ `model` には `{ routine, reasoning, advanced }` の3つのモデルをまとめて指定します。各値には[単一モデルと同じ型](#model-に渡せる値)を使います。

| 階層 | 用途 |
| --- | --- |
| `routine` | 質問の分類と単純な照会 |
| `reasoning` | 複数の結果に基づく判断 |
| `advanced` | 複数の制約を伴う計画 |

### モデルの選び方

3階層すべてを設定すると、質問ごとに分類用の `routine` 呼び出しが1回増えます。時間がかかり、トークン予算も消費します。分類に使うのは質問文だけなので、過去の発言、ファイル、ツール、アプリの指示にある情報を見落とすことがあります。

分類結果が不正な場合や、`routine` を選んだ確信度が80%未満の場合は `reasoning` を使います。

選んだモデルが呼び出しを提案して回答します。照会が成功すれば同じモデルを使い、提案の修正が必要なら次の試行で1段階上げます。上限は `advanced` です。同じスレッドでも新しい質問では選び直します。承認、拒否、復元では分類しません。

## 接続先を切り替える

プロバイダーを比較するときは質問とツールをそろえ、モデルの接続先だけを変えます。

| プロバイダー | 接続方法 |
| --- | --- |
| OpenAI | `openai(id)` |
| Anthropic | `@ai-sdk/anthropic` の `anthropic(id)` |
| Google | `@ai-sdk/google` の `google(id)` |
| OpenRouter | [Playground のプロバイダー](../../playground) |
| Vercel | `ai` の `gateway(id)` |
| Workers AI | `createOpenAI({baseURL, apiKey}).chat(id)` |
| LiteLLM | 設定済みの互換エンドポイントを使用 |

`openai(id)` は Responses API を使います。Chat Completions のエンドポイントには `openai.chat(id)` を使います。

### エンドポイントの対応状況を確認する

選んだ接続先でツール呼び出し、ファイル形式、型付き回答への対応を確認します。[トランスポートのテスト](../../test/providers.mjs)では公式 SDK とローカルの応答を使います。

## レビュアーを選ぶ

### SDK がレビュアーを選ぶ順序

3階層の場合、以下の `model` は `routine` を指します。履歴の圧縮も担当します。ターン中に階層が変わってもレビュアーは変わりません。

1. `createAgent` に明示した `reviewer` を最優先します。
2. 指定がなければ、`workersProvider` のようにプロバイダーが提供する `model.reviewer` を使います。
3. どちらもなければ `model` が自身の提案をレビューします。

SDK はエージェントの作成時にレビュアーを選びます。有効な判定が返らない場合、レビュアーを切り替えずにターンを停止します。

### `reviewer` を指定する場合

既定の動作を使うには `reviewer` を省きます。変更する場合は次から選びます。

| レビュー方法 | `reviewer` の値 | 提案の評価方法 |
| --- | --- | --- |
| 別の言語モデル | `google('gemini-2.5-flash')` | モデルがレビューの指示を読んで判定を返します。 |
| 判断モデル | `google.decisionModel('gemini-decision-2')` | Decisions エンドポイントが SDK の示す選択肢から1つを選びます。 |
| 独自の判断サービス | `DecisionProvider` 関数 | アダプターがサービスの応答を SDK の基準に沿って選択肢に対応付けます。 |

添付ファイルがあり、利用可能なツールがある場合は、ファイル形式に対応する言語モデルを選びます。テキスト専用の判断モデルでは提案や回答の生成前にリクエストが拒否されます。3階層の場合、分類の料金はすでに発生している可能性があります。

### レビューの対象

- ツール呼び出しでは、例えば4人の依頼に6人を提案した場合、レビュアーが引数を却下できます。SDK は呼び出しを見送り、モデルに修正や聞き返しを促します。同じ照会の再審査は1回までです。新しい照会を挟まずに却下済みの変更を再提案した場合は、利用者への確認や、不明な点の説明を促します。
- 生成した回答では、アクションが使える場合に未実行の変更を完了と誤って報告していないかも確認します。ターンの残り予算内で修正を求められます。アクションが利用できない場合は省略します。

レビューもターンの予算を使います。レビュアーには引数の説明と、複数ツールの照会時には他の認可済み照会の名前とフィールドが見えます。レビューを通過しても利用者の[承認](../typescript/approval.md)は別途必要です。

### 判断用エンドポイントへの対応

TypeScript では OpenAI、Google、AI Gateway など、選択式の質問に対応し元の判断結果を取得できる AI SDK v4 の判断モデルを使えます。Claude には通常の言語モデルを使います。

既存の判断サービスには次のアダプターも `reviewer` として使えます。

| インポート元 | `reviewer` に渡す値 |
| --- | --- |
| `@agent-inside/core/openrouter` | OpenRouter SDK v1 の Decisions リソースを使う `openRouterJev(client.decisions)` |
| `@agent-inside/core/vercel` | `vercelDecisions(gatewayKey)` |
| `@agent-inside/core/cloudflare` | `workersJev(env.AI, gatewayId)` |

Workers AI Responses アダプターには Workers AI バインディング、設定済みゲートウェイ、`@ai-sdk/openai` を使います。`@agent-inside/core/cloudflare` から `workersProvider` をインポートし、`workersProvider(env.AI, gatewayId, 'gpt-4.1')` を `model` に渡します。生成は OpenAI、レビューは Workers Jev が担当します。

### 独自の判断プロバイダー

`DecisionProvider` は入力オブジェクトと任意の `AbortSignal` を受け取り、判定を含む Promise を返します。

| フィールド | 型 | 入出力 | 意味 |
| --- | --- | --- | --- |
| `instructions` | 文字列 | 入力 | レビューの指示。 |
| `messages` | LanguageModelV4Prompt | 入力 | レビュー対象の会話。 |
| `criteria` | 文字列のレコード | 入力 | 選択肢と判断基準。 |
| `choice` | 文字列または `null` | 出力 | 選択したキーまたは判定不能を示す値。 |
| `tokens` | 数値 | 任意の出力 | 今回のレビューの総使用量。 |
