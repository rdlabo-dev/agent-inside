# ログ

既存のロガーを渡すと、実行したツール、レビューの判断、各ステップの所要時間を確認できます。省略すると SDK の診断ログは無効になります。

```ts
const agent = createAgent({ model, tools, logger: console })
```

```python
import logging

agent = Agent(model, tools=tools, logger=logging.getLogger("agent"))
```

TypeScript は `debug`、`info`（NestJS は `log`）、`warn`、`error` にオブジェクトを1つ渡します。Pino や Winston も使えます。Python は読みやすいメッセージと `record.agent_inside` の構造化フィールドを渡します。レベルと出力先はアプリで設定します。単独の Python スクリプトなら `logging.basicConfig(level=logging.DEBUG)` を使えます。stdio トランスポートでは標準出力にログを出さないでください。

個別の呼び出しには debug を有効にします。完了・承認待ちは info、`outcome_unknown` など他の停止は warning、エラーは error です。以下のフィールド名は両 SDK で共通です。

| フィールド | 型 | 記録される条件と内容 |
| --- | --- | --- |
| `message` | 文字列 | TypeScript のログ項目。Python は可読メッセージを別に記録。 |
| `event` | 文字列 | 常に記録。`generate`、`tool.review`、`answer.review`、`read`、`preview`、`execute`、`turn` のいずれか。 |
| `durationMs` | 数値 | イベントごとの経過時間。 |
| `operation` | 文字列 | ターンの操作。`run`、`propose`、`approve`、`reject`、`restore` のいずれか。 |
| `tool` | 文字列 | 取得できた場合のツール名。 |
| `verdict` | 文字列 | 取得できた場合のレビュー結果。 |
| `tokens` | 数値 | モデル呼び出しで報告された使用量。 |
| `totalTokens` | 数値 | 判明している場合のターン全体の使用量。 |
| `finishReason` | 文字列 | `completed`、`pending`、`outcome_unknown` または[停止理由](errors.md#ターンが停止した場合)。 |
| `actionStatus` | 文字列 | 保存済みレシートの状態。`completed`、`declined`、`not_executed` のいずれか。 |
| `limitReason` | 文字列 | 判明している場合の[上限の詳細](context.md#制限)。 |
| `failed` | 真偽値 | 呼び出しで例外が発生。終了理由がない場合もあります。 |

`execute` イベントはコールバックの実行時間を測ります。業務上の結果はレシートで確認します。ターンが完了していても、アクションは拒否されていることがあります。

MCP の照会とアクションには `createMcpServer`、`create_mcp_server`、`register_tools` に同じオプションを渡します。直接呼び出しの診断は別です。TypeScript は呼び出しオプションにロガーを渡し、Python は agent_inside.tools ロガーの DEBUG を有効にします。ツール名は固定し、個人情報を含めません。プロンプト、引数、出力、例外メッセージ、スレッドやアクションの ID は記録されません。アプリ独自のログにもスレッド ID や変更案の ID を出力しないでください。

圧縮（`compress`）、生成（`generate`）、レビュー（`review`）、照会（`read`）の画面更新には `onProgress` または `on_progress` を使います。進捗コールバックで例外が発生すると操作は中断されます。ロガーの障害は SDK が隔離するため進捗通知に影響しません。
