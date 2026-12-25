# エージェント API リファレンス（Python）

## Agent()

| プロパティ | 型 | 必須 | 既定値 | 説明 |
| --- | --- | --- | --- | --- |
| `model` | [`generate` を持つオブジェクト](python-models.md#model-に渡せる値)または[3つのモデル](../python/agent.md#質問の難易度でモデルを切り替える) | はい | — | 回答の生成や呼び出しの提案を行います。 |
| `tools` | デコレーターを適用した関数の列 | いいえ | 空 | このエージェントに必要な操作だけを登録します。 |
| `reviewer` | [`review` を持つオブジェクト](../python/agent.md#レビュアーを選ぶ) | いいえ | `model` | ルーティング時の既定のレビュアーは `routine` です。呼び出しの提案を検査し、アクションがある場合は変更完了を誤って報告していないか回答も検査します。 |
| `version` | 文字列 | アクションがある場合 | なし | 保存済みの契約を識別します。 |
| `logger` | [ロガー](logging.md) | いいえ | なし | 診断情報を記録します。 |

## async agent.run()

質問を渡し、オプションはキーワード引数で指定します。モデルに見える情報は[コンテキストと履歴](context.md)を参照してください。

| プロパティ | 型 | 必須 | 既定値 | 説明 |
| --- | --- | --- | --- | --- |
| `question` | 文字列 | 質問するターン | — | 利用者のメッセージ。 |
| `context` | アプリで定義 | ツールが必要とする場合 | なし | 最新の権限とサービスを渡します。 |
| `storage` | [スレッドのストレージ](../python/storage.md) | アクションまたは保存済みスレッドがある場合 | なし | 呼び出し元ごとにターンを保存します。 |
| `thread_id` | UUID 文字列 | 追加質問時 | ストレージがあれば新規スレッド | [保存した会話を続けます](../python/storage.md#追加の質問をする)。 |
| `prior` | `Sequence[tuple[str, str]]` | いいえ | 空 | 初回のみ指定できる[アプリの履歴](../python/storage.md#アプリにある履歴から始める)。`thread_id` は省きます。 |
| `instructions` | 文字列 | いいえ | なし | 今回のターンで使う信頼済みのアプリの指示。 |
| `ephemeral` | JSON オブジェクト | いいえ | なし | 今回のターンでモデルに渡す情報。 |
| `files` | [添付ファイル](../python/agent.md#写真から料理を特定する) | いいえ | 空 | 順番にファイルを送ります。 |
| `output` | Python の型 | いいえ | テキスト | [型付きの回答](../python/agent.md#型付きの回答を受け取る)を求めます。 |
| `on_progress` | コールバック | いいえ | なし | `compress`、`generate`、`review`、`read` を受け取ります。 |
| `token_budget` | 整数 | いいえ | 個別の予算なし | 分類、生成、レビューのトークン数を制限します。 |
| `preview` | 真偽値 | いいえ | `True` | 利用者の承認を必須にします。変更できるのはホストだけです。 |
| `approval_timeout_ms` | 整数 | いいえ | 900000 | 変更案ごとの有効期間をミリ秒単位の正の整数で指定します。 |

### 承認と拒否

質問は省き、次のフィールドと同じ範囲の `storage`、最新の `context` だけを渡します。[判断を受け取る](../python/approval.md#チャットで承認を求める)にはアクションの登録が必要です。

| プロパティ | 型 | 必須 | 既定値 | 説明 |
| --- | --- | --- | --- | --- |
| `action_id` | 文字列 | はい | — | 表示中の変更案の ID を使います。 |
| `action` | 文字列 | はい | — | 選択後に `approve` または `reject` を送ります。 |

## 結果

`result.status` でアプリの次の処理を決めます。

| ステータス | 対応 |
| --- | --- |
| `completed` | `result.output` から回答や型付きの結果を読み取ります。 |
| `pending` | [変更案を表示して判断を求めます](../python/approval.md#確定または拒否する)。 |
| `executed` | `output` の公開用確認文を表示し、レコードを再読み込みします。 |
| `rejected` | 利用者が拒否しました。レコードは変更しません。 |
| `not_executed` | サービスが未実行を確認しました。再提案前に最新情報を取得します。 |
| `outcome_unknown` | 再試行前に[元のレシートを確認](errors.md#実行結果が不明な場合)します。 |

| プロパティ | 型 | 取得できる場合 |
| --- | --- | --- |
| `status` | 文字列 | 常に取得可能。上記6種類の状態を参照。 |
| `thread_id` | 文字列 | ストレージ用にスレッド ID が返った場合。 |
| `output` | テキストまたは型付きの回答 | `completed` は回答、`executed`、`rejected`、`not_executed` はレシート本文。 |
| `action_id` | 文字列 | 承認待ちの変更案またはレシート。 |
| `tool_id` | 文字列 | 承認待ちのみ。アクション定義を識別します。 |
| `summary` | 文字列 | 承認待ちのみ。 |
| `changes` | オブジェクト | 承認待ちのみ。 |
| `warnings` | 文字列のリスト | 承認待ちの場合に任意で付与。 |
| `expires_at` | 整数 | 承認待ちのみ。ミリ秒単位の Unix 時刻。 |

## 停止したターンに対処する

`agent_inside` の `AgentError` を捕捉し、`reason` と `limit_reason` を確認します。アプリの例外は別に伝播します。書き込みの再試行前に[復旧方法を選びます](errors.md#ターンが停止した場合)。

## async agent.restore()

`await agent.restore(thread_id, context=context, storage=storage)` は[保存した会話と最新の結果](../python/storage.md#追加の質問をする)を返します。ツールが必要とする場合は `context` を渡します。

## async agent.handle()

質問、判断、復元を1つの[認証付き HTTP エンドポイント](../examples/http.md)で扱います。

`await agent.handle(scope, receive, send, context=context, storage=storage)` はレスポンスを送信し、`None` を返します。

| ASGI の必須引数 | 型 | 用途 |
| --- | --- | --- |
| `scope` | 辞書 | HTTP リクエストのメタデータ。 |
| `receive` | 非同期の呼び出し可能オブジェクト | リクエストイベントを読み取ります。 |
| `send` | 非同期の呼び出し可能オブジェクト | レスポンスイベントを送信します。 |

ホストのオプションは `context`、`storage`、`instructions`、`ephemeral`、`token_budget`、`preview`、`approval_timeout_ms` です。[既定値は質問時と同じ](#async-agentrun)です。

[Python リファレンス](python.md#agent)
