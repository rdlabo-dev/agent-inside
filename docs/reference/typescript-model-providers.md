# モデルプロバイダー（TypeScript）

関数 `createAgent()` のプロパティ `model` にはプロバイダーが返す言語モデルを、プロパティ `reviewer` には必要に応じてレビュー用のモデルや関数を渡します。[モデルの型とレビュアーの選択順序](typescript-models.md)は Core の仕様を参照してください。

## 接続先を切り替える

表の `id` には接続先で使うモデル ID を指定します。

| プロバイダー | 接続方法 |
| --- | --- |
| OpenAI | `@ai-sdk/openai` の `openai(id)` |
| Anthropic | `@ai-sdk/anthropic` の `anthropic(id)` |
| Google | `@ai-sdk/google` の `google(id)` |
| OpenRouter | `@openrouter/ai-sdk-provider` の [`createOpenRouter({ apiKey })(id)`](../../playground/run.js) |
| Vercel | `ai` の `gateway(id)` |
| Workers AI | `@ai-sdk/openai` の `createOpenAI({ baseURL, apiKey }).chat(id)` |
| LiteLLM | `createOpenAI({ baseURL, apiKey }).chat(id)` で互換エンドポイントを指定 |

`openai(id)` は Responses API を使います。Chat Completions のエンドポイントには `openai.chat(id)` を使います。

### エンドポイントの対応状況を確認する

選んだ接続先でツール呼び出し、ファイル形式、型付き回答への対応を確認します。[トランスポートのテスト](../../test/providers.mjs)では公式 SDK とローカルの応答を使います。

## 判断用エンドポイントへの対応

TypeScript では OpenAI、Google、AI Gateway など、選択式の質問に対応し元の判断結果を取得できる AI SDK v4 の判断モデルを使えます。Claude には通常の言語モデルを使います。

既存の判断サービスには次のアダプターも `reviewer` として使えます。

| インポート元 | `reviewer` に渡す値 |
| --- | --- |
| `@agent-inside/core/openrouter` | OpenRouter SDK v1 の Decisions リソースを使う `openRouterJev(client.decisions)` |
| `@agent-inside/core/vercel` | `vercelDecisions(gatewayKey)` |
| `@agent-inside/core/cloudflare` | `workersJev(env.AI, gatewayId)` |

Workers AI Responses アダプターには Workers AI バインディング、設定済みゲートウェイ、`@ai-sdk/openai` を使います。`@agent-inside/core/cloudflare` から `workersProvider` をインポートし、`workersProvider(env.AI, gatewayId, 'gpt-4.1')` を `model` に渡します。生成は OpenAI、レビューは Workers Jev が担当します。

## 独自の判断プロバイダー

型 [`DecisionProvider`](@agent-inside.core.md#decisionprovider) の関数は入力オブジェクトと任意の `AbortSignal` を受け取り、判定を含む Promise を返します。

| フィールド | 型 | 入出力 | 意味 |
| --- | --- | --- | --- |
| `instructions` | 文字列 | 入力 | レビューの指示。 |
| `messages` | LanguageModelV4Prompt | 入力 | レビュー対象の会話。 |
| `criteria` | 文字列のレコード | 入力 | 選択肢と判断基準。 |
| `choice` | 文字列または `null` | 出力 | 選択したキーまたは判定不能を示す値。 |
| `tokens` | 数値 | 任意の出力 | 今回のレビューの総使用量。 |
