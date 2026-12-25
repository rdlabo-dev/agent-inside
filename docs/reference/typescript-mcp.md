# MCP API リファレンス（TypeScript）

## MCP クライアントのアクセス範囲

SDK はツールの一覧取得時と実行直前に [`enabled`](typescript-tools.md#enabled-と-context-でアクセス権を確認する) を確認します。非表示のツールは名前を指定しても呼び出せません。ホストがリクエストごとに[認可](../typescript/authorization.md)します。照会ではストレージファクトリーを呼び出しません。

配列を返す照会では、MCP 2026-07-28 のクライアントは配列を直接受け取ります。

### 即時実行を許可する

[予約を変更するツール](../typescript/approval.md#ツールの実行前に承認を求める)には承認済みの版が必要です。この設定は版や変更案の ID なしで書き込めるハンドラーだけに使います。公開するすべての変更を即時実行できる場合、登録時に `preview: false` を指定し、`approve` を省きます。書き込みの追跡には範囲を限定したストレージファクトリーを残します。クライアントはツール引数からこの設定を変更できません。

## createMcpServer

| プロパティ | 型 | 必須 | 既定値 | 説明 |
| --- | --- | --- | --- | --- |
| `name` | 文字列 | はい | — | サーバー名。 |
| `version` | 文字列 | はい | — | サーバーのバージョン。 |
| `tools` | ツール名とツールの対応表 | はい | — | 全ツールに `enabled` を設定します。 |
| `logger` | [ロガー](logging.md) | いいえ | なし | 呼び出しとターンを記録します。 |
| `storage` | 関数 | `preview` を定義する場合 | なし | 現在のコンテキストから[スレッドのストレージ](../typescript/storage.md)を取得します。 |
| `preview` | 真偽値 | いいえ | `true` | 承認に関するホストの方針。 |
| `approve` | 関数 | 変更案を提示する場合 | なし | `threadId` と `context` を含む承認待ちの変更案を受け取り、真偽値の Promise を返します。即時書き込みでは省きます。 |

## リクエストの処理とツールの登録

権限を確認するツールを登録した場合は、両メソッドの第2引数にプロパティ `context` を指定します。メソッド `handle()` ではリクエストごとに利用者を認証します。メソッド `register()` では登録時に公開するツールが決まるため、利用者や権限の範囲が変わったら登録し直します。

| メソッド | 必須引数 | 戻り値 |
| --- | --- | --- |
| `handle(request, { context })` | Fetch の `request` | `Promise<Response>` |
| `register(server, { context })` | 既存の MCP `server` | 登録済みの `McpServer` |

- [TypeScript リファレンス](@agent-inside.mcp.md#createmcpserver)
- [登録テスト](../../test/mcp-read.mjs)
