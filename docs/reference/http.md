# HTTP プロトコル

[ルートを設定する](../examples/http.md)

## リクエスト

`Content-Type: application/json` を設定し、64 KiB 以内の UTF-8 JSON を送ります。次のフィールドだけを使い、ID は変更せずに返します。どちらの SDK も JavaScript の `String.trim()` と同様に質問の前後の空白を除き、空の質問を拒否します。

| リクエスト | JSON 本文 |
| --- | --- |
| 質問 | `{ "question": "4人で座れますか？" }` |
| 会話の続き | `{ "threadId": "...", "question": "6人なら？" }` |
| 復元 | `{ "threadId": "...", "restore": true }` |
| 承認 | `{ "actionId": "...", "action": "approve" }` |
| 拒否 | `{ "actionId": "...", "action": "reject" }` |

表示中の変更案の ID を `actionId` に指定します。利用者が明示的に選んだ後で `action` に `"approve"` または `"reject"` を設定します。クライアントからコンテキストや使用量の上限は指定できません。

## レスポンス

ストレージを使わない照会が成功すると `status` と、回答を格納した `output` が返ります。

```json
{"status":"completed","output":"19:00"}
```

ストレージがあれば、照会だけでもスレッドの保存後に `handle` が `threadId` を返します。追加質問にはその UUID を付けます。最初のターンが保存前に停止した場合、再試行時は ID を省きます。

同じ UUID と `restore: true` を送ると、照会専用のエージェントでも保存済みの会話を取り出せます。ストレージを選ぶ前に会話へのアクセス権を確認してください。JSON と SSE のどちらでも保持されている利用者の発言と回答が返ります。`threadId` が UUID でなければストリーミング開始前に HTTP 400 を返します。

```json
{
  "threadId": "00000000-0000-4000-8000-000000000001",
  "status": "completed",
  "output": "19:00",
  "history": [
    { "role": "user", "content": "何時に空席がありますか？" },
    { "role": "assistant", "content": "19:00" }
  ]
}
```

`history` が含まれるのは復元時だけです。表示前に[保持される内容](context.md#会話履歴)を確認します。復元した出力がすでに最後の回答に含まれていることがあります。

### 承認待ち

`status` が `pending` なら要約、変更点、警告、有効期限を表示します。判断を送るため、表示中の `actionId` を保持します。次の [ASGI の例](../../test/app_http.py)では ID を短縮しています。

```json
{
  "status": "pending",
  "threadId": "...",
  "actionId": "...",
  "toolId": "booking.update",
  "summary": "人数を変更しますか？",
  "changes": { "guests": 4 },
  "warnings": ["返金不可"],
  "expiresAt": 1797927492855
}
```

### 承認後

書き込みが確定したことを示すのは `executed` だけです。拒否は `rejected`、未実行を確認できた場合は `not_executed` です。現在の結果がなければ復元時に履歴と `status: null` が返ります。`outcome_unknown` の場合は再試行前に元のレシートを確認します。JSON と SSE では承認待ちの変更案と復元したレシートに `actionId` が含まれます。応答を失った場合は送信した ID と照合します。

```json
{
  "status": "executed",
  "output": "4人で予約しました",
  "threadId": "..."
}
```

## HTTP ステータスコード

HTTP 200 の場合は `status` で回答、変更案、レシートを区別します。リクエストはストリーミング開始前に検証されます。

| ステータス | 意味 | 対象 |
| --- | --- | --- |
| 400 | 不正な JSON やメッセージフィールド（空の質問を含む） | JSON と SSE |
| 405 | POST 以外のメソッド | JSON と SSE |
| 406 | `Accept` で JSON も SSE も許可していない | JSON と SSE |
| 409 | `thread_conflict` | JSON |
| 413 | 本文が64 KiB を超過 | JSON と SSE |
| 415 | 未対応の `Content-Type` | JSON と SSE |
| 422 | `limit` または `max_steps` | JSON |
| 500 | ターンの処理または実行の開始に失敗 | JSON |

422 はターンの処理上限に達したことを示します。再試行前にリクエストや予算を調整してください。レート制限の解除を待っても解消しません。本文が64 KiB を超える場合はターン開始前に 413 を返します。

[ターンが停止](errors.md#ターンが停止した場合)すると JSON オブジェクトが返ります。例は `{"error":"thread_conflict"}`、`{"error":"limit","limitReason":"token_budget"}`、`{"error":"max_steps"}`、`{"error":"error"}` です。`limit` の場合、`limitReason` は `request_size`、`token_budget` のいずれか、または省略されます。500 応答では内部情報を省きます。400 や 413 などリクエストエラーの本文は空です。

## ストリーミング

進捗と最終回答を受け取るには `Accept: text/event-stream` を送ります。ハンドラーは `Accept` の重みを考慮し、既定で JSON を返します。簡単なやり取りの例を示します。

```text
event: progress
data: "generate"

event: result
data: {"status":"completed","output":"19:00"}
```

SDK が[過去のターンを要約する](context.md#長い会話)場合は `generate` の前に進捗イベント `compress` が入ります。

ストリーミング開始後の HTTP ステータスは 200 のままです。終了イベントは両方に対応してください。成功時の `result` には上記と同じ JSON が入ります。`error` には JSON 応答と同じエラーオブジェクトが入り、取得できれば上限の詳細も含みます。

切断するとクライアントは待機をやめます。Fetch と ASGI では実行開始前にキャンセルすれば書き込みを防げます。開始後はサーバーがレシートの保存まで続行します。プロセスの停止やストレージ障害で結果が不明になる場合があります。次の変更を提案する前に[結果が不明な書き込みを復元](errors.md#実行結果が不明な場合)します。

## 制限

ランタイムの上限は質問が16 KiB、添付前のシリアライズ済みモデルリクエストが64 KiB です。添付の制限はホストで設けます。上限の詳細とトークン数は[ターンのログ](context.md#制限)で確認します。

ホストはリクエストごとに `tokenBudget` または `token_budget` を設定できます。生成とレビューを毎回集計します。予算を使い切った場合や、プロバイダーの報告が欠落、負数、小数、安全な整数の範囲外の場合は次のモデル呼び出しを停止します。1回の応答で残りの予算を超えることがあります。
