# エージェント API リファレンス（TypeScript）

## createAgent()

| プロパティ | 型 | 必須 | 既定値 | 説明 |
| --- | --- | --- | --- | --- |
| `model` | [言語モデル](typescript-models.md#model-に渡せる値)または[3つのモデル](../typescript/agent.md#質問の難易度でモデルを切り替える) | はい | — | 回答の生成や呼び出しの提案を行います。 |
| `tools` | ツール名とツールの対応表 | いいえ | 空 | このエージェントに必要な操作だけを登録します。 |
| `reviewer` | [言語モデル、判断モデルまたは `DecisionProvider`](../typescript/agent.md#レビュアーを選ぶ) | いいえ | `model.reviewer` または `model` | ルーティング時の既定のレビュアーは `routine` です。呼び出しの提案を検査し、アクションがある場合は変更完了を誤って報告していないか回答も検査します。 |
| `version` | 文字列 | アクションがある場合 | なし | 保存済みの契約を識別します。 |
| `logger` | [ロガー](logging.md) | いいえ | なし | 診断情報を記録します。 |

## async agent.run()

質問するときは、第1引数に質問文、第2引数に必要なプロパティをまとめたオブジェクトを渡します。モデルに見える情報は[コンテキストと履歴](context.md)を参照してください。

| プロパティ | 型 | 必須 | 既定値 | 説明 |
| --- | --- | --- | --- | --- |
| `context` | アプリで定義 | ツールが必要とする場合 | なし | アプリが確定した値や最新の権限、サービスをツールに渡します。 |
| `storage` | [スレッドのストレージ](../typescript/storage.md) | アクションまたは保存済みスレッドがある場合 | なし | 呼び出し元ごとにターンを保存します。 |
| `threadId` | UUID 文字列 | 追加質問時 | ストレージがあれば新規スレッド | [保存した会話を続けます](../typescript/agent.md#エージェントを実行する)。 |
| `prior` | `readonly (readonly [string, string])[]` | いいえ | 空 | 初回のみ指定できる[アプリの履歴](../typescript/agent.md#アプリにある履歴から始める)。`threadId` は省きます。 |
| `instructions` | 文字列 | いいえ | なし | 今回のターンで使う信頼済みのアプリの指示。 |
| `ephemeral` | JSON オブジェクト | いいえ | なし | 今回の質問に対するモデルの[判断材料](../typescript/agent.md#アプリの情報をモデルに渡す)を渡します。 |
| `files` | [添付ファイル](../typescript/agent.md#画像や-pdf-を添付する) | いいえ | 空 | 順番にファイルを送ります。 |
| `output` | オブジェクトスキーマ | いいえ | テキスト | [型付きの回答](../typescript/agent.md#型付きの回答を受け取る)を求めます。 |
| `onProgress` | コールバック | いいえ | なし | `compress`、`generate`、`review`、`read` を受け取ります。 |
| `tokenBudget` | 整数 | いいえ | 個別の予算なし | 分類、生成、レビューのトークン数を制限します。 |
| `preview` | 真偽値 | いいえ | `true` | 利用者の承認を必須にします。変更できるのはホストだけです。 |
| `approvalTimeoutMs` | 整数 | いいえ | 900000 | 変更案ごとの有効期間をミリ秒単位の正の整数で指定します。 |
| `signal` | AbortSignal | いいえ | なし | リクエストをキャンセルします。 |

### 承認と拒否

質問は省き、次のフィールドと同じ範囲の `storage`、最新の `context`、必要に応じて `signal` だけを渡します。[判断を受け取る](../typescript/approval.md#チャットで承認を求める)にはアクションの登録が必要です。

| プロパティ | 型 | 必須 | 既定値 | 説明 |
| --- | --- | --- | --- | --- |
| `actionId` | 文字列 | はい | — | 表示中の変更案の ID を使います。 |
| `action` | 文字列 | はい | — | 選択後に `approve` または `reject` を送ります。 |

## 結果

メソッド `agent.run()` が返した結果のプロパティ `status` に応じて、アプリの次の処理を決めます。例外で停止した場合は[停止理由](errors.md#ターンが停止した場合)を確認します。

| ステータス | 対応 |
| --- | --- |
| `completed` | `result.output` から回答や型付きの結果を読み取ります。 |
| `pending` | [変更案を表示して判断を求めます](../typescript/approval.md#チャットで承認を求める)。 |
| `executed` | `output` の公開用確認文を表示し、レコードを再読み込みします。 |
| `rejected` | 利用者が拒否しました。レコードは変更しません。 |
| `not_executed` | サービスが未実行を確認しました。再提案前に最新情報を取得します。 |
| `outcome_unknown` | 再試行前に[元のレシートを確認](errors.md#実行結果が不明な場合)します。 |

| プロパティ | 型 | 取得できる場合 |
| --- | --- | --- |
| `status` | 文字列 | 常に取得可能。上記6種類の状態を参照。 |
| `threadId` | 文字列 | ストレージ用にスレッド ID が返った場合。 |
| `output` | テキストまたは型付きの回答 | `completed` は回答、`executed`、`rejected`、`not_executed` はレシート本文。 |
| `actionId` | 文字列 | 承認待ちの変更案またはレシート。 |
| `toolId` | 文字列 | 承認待ちのみ。アクション定義を識別します。 |
| `summary` | 文字列 | 承認待ちのみ。 |
| `changes` | オブジェクト | 承認待ちのみ。 |
| `warnings` | 文字列のリスト | 承認待ちの場合に任意で付与。 |
| `expiresAt` | 整数 | 承認待ちのみ。ミリ秒単位の Unix 時刻。 |

## 停止したターンに対処する

`@agent-inside/core` の `AgentError` を捕捉し、`reason` と `limitReason` を確認します。アプリの例外は別に伝播します。書き込みの再試行前に[復旧方法を選びます](errors.md#ターンが停止した場合)。

## async agent.restore()

`await agent.restore(threadId, { context, storage })` は[チャット履歴と最新の実行結果](../typescript/agent.md#会話を取り出す)を返します。ツールが必要とする場合は `context` を渡します。

## async agent.handle()

質問、判断、復元を1つの[認証付き HTTP エンドポイント](../examples/http.md)で扱います。

`return agent.handle(request, { context, storage })` は Fetch の `request` を受け取り、`Promise<Response>` を返します。

ホストが指定できるプロパティは `context`、`storage`、`instructions`、`ephemeral`、`tokenBudget`、`preview`、`approvalTimeoutMs` です。[既定値は質問時と同じ](#async-agentrun)です。

[TypeScript リファレンス](@agent-inside.core.md#createagent)
