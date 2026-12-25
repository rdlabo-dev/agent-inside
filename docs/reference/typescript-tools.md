# ツール API リファレンス（TypeScript）

## ツールの定義

### `id` でツールを識別する

例えば `booking.get` は別のリクエストでも同じ操作を識別します。ID は照会では任意、承認を求めるツールでは必須です。モデルと MCP クライアントは `tools` のキーを呼び出し名に使います。

### `description` で呼び出す場面を説明する

何をするツールでいつ使うかをモデルと MCP クライアントに伝えます。「ID で」と書くと空席検索と区別でき、通貨を明記すると合計金額を解釈しやすくなります。

### `enabled` と `context` でアクセス権を確認する

プロパティ `enabled` に関数を指定すると、SDK は呼び出し元が渡したプロパティ `context` の値をその関数に渡します。[空席照会の例](../typescript/tools.md#3-プロパティ-enabled-でアクセスを制御する) では、権限が `none` なら判定結果は `false` です。直接呼び出すと例外 `Error: Access denied` が発生し、コールバック `execute` は実行されません。

`enabled` を省略すると直接呼び出しとチャットは既定で許可されます。外部 MCP クライアントへの公開には明示的なアクセス規則が必要です。指定がないと照会だけでもサーバーの作成に失敗します。

| `enabled` | 直接照会 | チャット | MCP |
| --- | --- | --- | --- |
| 省略 | 許可 | 利用可能 | 登録失敗 |
| `true` | 許可 | 利用可能 | 利用可能 |
| `false` | 拒否 | 非表示 | 非表示 |
| 関数 | 真なら許可 | 真なら表示 | 真なら表示 |

公開データには `enabled: true` を使います。非公開データではアプリでボタンを隠す場合もツールの権限確認を残します。

[複数のツールを登録する場合](../typescript/tools.md#複数のツールを利用する)、エージェントと MCP サーバーは全ツールが必要とする情報をまとめた型を推論します。例えば、予約の照会に `userId` と `permission`、店舗の検索に `venueId` が必要なら、3つのプロパティをまとめて渡します。変数 `context` には、型 [`ToolServices<typeof tools>`](@agent-inside.core.md#toolservices) を指定できます。

### `inputSchema` で引数を定義する

SDK はコードを実行する前に引数を検証します。モデルは `bookingId` が必須の文字列だと分かるため、「B42」を正しいフィールドに指定しやすくなります。

### `outputSchema` で公開する結果を定義する

標準のチャットアダプターはツールの説明に出力スキーマを含めます。`guests` と `total` が見えると、人数や料金の質問でモデルがこのツールを選びやすくなります。呼び出し元に公開できるフィールドだけを返します。SDK は結果を渡す前に検証します。ここでは人数と合計を公開し、スタッフ向けメモなどは除外します。

### `execute` で処理を実行する

`execute` は検証済みの引数を受け取ります。関数 `getBooking` ではプロパティ `context.userId` を使って、本人の予約だけを検索します。ハンドラーは値または Promise を返せます。

### 登録名、`id`、`actionId` の違い

| 識別子 | 例 | 用途 |
| --- | --- | --- |
| 登録名 | `tools: { updateBooking }` の `updateBooking` | モデルや MCP クライアントが呼び出す名前。 |
| `id` | `'booking.update'` | リクエストをまたいでツールを識別します。`preview` を定義する場合は必須です。 |
| `actionId` | `result.actionId` | 承認待ちの変更案を1件識別します。利用者が確認した変更案の ID を使います。 |

保存した会話を再開するときは登録名とツール ID を維持します。エージェントと MCP サーバーは照会も含め ID の重複を拒否します。

## ツールのプロパティと呼び出し

### `tool()` のプロパティ

| プロパティ | 型 | 必須 | 既定値 | 用途 |
| --- | --- | --- | --- | --- |
| `id` | 文字列 | `preview` を定義する場合 | なし | 登録先で一意の固定識別子。 |
| `description` | 文字列 | はい | — | 呼び出す場面を説明します。 |
| `enabled` | 真偽値または関数 | MCP | [呼び出し元による](#enabled-と-context-でアクセス権を確認する) | 呼び出し元のコンテキストを確認します。 |
| `inputSchema` | オブジェクトスキーマ | はい | — | 引数を検証します。 |
| `outputSchema` | スキーマ | はい | — | 公開する結果を検証します。 |
| `preview` | 関数 | 実行前に承認を求める場合 | 承認手順なし | 書き込まずに[変更案](../typescript/approval.md#ツールの実行前に承認を求める)を計算します。 |
| `execute` | 関数 | はい | — | 検証済みの引数で操作を実行します。 |

戻り値の関数は `id`、`description`、`enabled`、`inputSchema`、`outputSchema` を公開します。[TypeScript のシグネチャ](@agent-inside.core.md#tool)を参照してください。

### `preview` と `execute` の引数

どちらのハンドラーも第1引数に検証済みの入力、第2引数に次のプロパティを持つオブジェクトを受け取ります。Promise も返せます。

| プロパティ | 型 | 取得できる場合 |
| --- | --- | --- |
| `context` | アプリで定義 | 今回の呼び出しでアプリが渡す値。 |
| `signal` | AbortSignal | 照会、プレビュー、即時書き込みで利用できる場合。 |
| `revision` | 文字列 | 承認済みの書き込みのみ。確認した条件を識別します。 |
| `actionId` | 文字列 | 承認済みの書き込みのみ。承認した操作を識別します。 |

承認済みの書き込みを開始すると、接続が切れても SDK は結果の記録まで処理を続けます。

### 直接呼び出しのプロパティ

| プロパティ | 型 | 必須 | 既定値 | 用途 |
| --- | --- | --- | --- | --- |
| `context` | アプリで定義 | 必要な場合 | なし | 現在の権限とサービス。 |
| `storage` | [ThreadStorage](../typescript/storage.md) | 提案、判断、復元 | なし | 認可済みの呼び出し元ごとに変更案とレシートを保持します。 |
| `version` | 文字列 | いいえ | ツールの `id` | 提案、判断、復元で同じ契約バージョンを使います。 |
| `preview` | 真偽値 | いいえ | `true` | ツールの実行前に承認を求めます。 |
| `approvalTimeoutMs` | 整数 | いいえ | 900000 | 変更案ごとの有効期間をミリ秒単位の正の整数で指定します。 |
| `actionId` | 文字列 | 判断時 | — | 表示中の変更案を識別します。 |
| `action` | 文字列 | 判断時 | — | `approve` または `reject` を渡します。 |
| `logger` | [ロガー](logging.md) | いいえ | なし | 今回の呼び出しを記録します。 |
| `signal` | AbortSignal | いいえ | なし | 確定前にキャンセルを要求します。復元時は省きます。 |

### 直接呼び出しの引数と戻り値

各呼び出しは Promise を返します。以下の例ではアプリが最新の `context` を、変更案を保存する場合は同じ範囲の `storage` も渡します。

#### 照会

`getBooking({ bookingId: 'B42' }, { context, storage })` は検証済みの出力を返します。`logger`、`signal`、`storage` を渡せます。直接の照会ではストレージにアクセスしません。

#### 承認を求める

`updateBooking({ guests: 4 }, { context, storage })` は [Result](typescript-agent.md#結果) を返します。`pending` なら変更案を表示します。引数は JSON で渡します。SDK は元の入力を保存し承認時に再検証します。

#### 承認または拒否する

`updateBooking({ actionId, action: 'approve', context, storage })` は [Result](typescript-agent.md#結果) を返します。オブジェクトを1つ渡し、元の引数は省きます。拒否には `'reject'` を使います。再び `pending` なら新たな判断が必要です。書き込みを確認できるのは `executed` だけです。

#### 復元

`updateBooking.restore(threadId, { context, storage })` の第1引数はスレッド ID（文字列）です。保存した結果を返し、現在の操作がなければ `null` を返します。

#### すぐに実行する

ツール定義の `preview` 関数は変更案を計算します。呼び出し時に指定する `preview: false` はこの手順を省きます。アプリが即時実行を許可した場合に限り、信頼するホストのコードから設定できます。

例えば `updateBooking({ guests: 4 }, { context, storage, preview: false })` には版や変更案の ID なしで書き込めるハンドラーが必要です。[承認の例](../typescript/approval.md#ツールの実行前に承認を求める)では意図的に拒否します。`version` と `approvalTimeoutMs` は省きます。戻り値は検証済みの出力または `{ status: 'not_executed' }` です。永続的な復旧が必要なら[ストレージを使う承認](../typescript/approval.md)を選びます。

### スキーマ

直接の照会には非同期バリデーターを含む [Standard Schema V1](../concepts/standards.md#standard-schema-と-json-schema) が使えます。チャット、構造化出力、MCP には Standard JSON Schema V1 にも対応するスキーマを選びます。`agent.handle` は `agent.run` と同じツールスキーマを使います。

- モデルの入力には draft-07、ツールの結果と MCP には draft-2020-12 を使います。
- Zod の入力オブジェクトは未知のキーを拒否します。他のバリデーターでも必要に応じて余分なフィールドを拒否するよう設定します。
- 変換は決定的にし、出力をスキーマで表せるようにします。予約を変更するツールの入力は有効な `Date` オブジェクトや通常の JSON 値に変換できます。
