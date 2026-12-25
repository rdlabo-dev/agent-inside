# MCP サーバーとクライアント（TypeScript）

## ローカルサーバーを起動する

[クイックスタート](../typescript/README.md#3-mcp-でツールを公開する) の関数 `tables` をローカルの MCP サーバーで公開し、クライアントから直接呼び出します。モデルや API キーは使いません。

すでにクイックスタートで変数 `server` を用意した場合は、[サーバーを起動する手順](#ローカルでリクエストを受け付ける) に進んでください。新しいファイルで試す場合は、次のパッケージとコードを使います。

```sh
npm install @agent-inside/core @agent-inside/mcp zod
```

```ts
import { createMcpServer } from '@agent-inside/mcp'
import { tool } from '@agent-inside/core'
import { z } from 'zod'

const tables = tool({
  description: '今夜の空席を調べる',
  enabled: true,
  inputSchema: z.object({ guests: z.int().positive() }),
  outputSchema: z.array(z.string()),
  execute: ({ guests }) => guests > 6 ? [] : guests <= 4 ? ['19:00', '20:00'] : ['20:00'],
})

const server = createMcpServer({
  name: 'restaurant',
  version: '1',
  tools: { tables },
})
```

### ローカルでリクエストを受け付ける

Node.js で HTTP リクエストを受け取るためにパッケージ `@hono/node-server` を追加します。

```sh
npm install @hono/node-server
```

```ts
import { serve } from '@hono/node-server'

serve({ hostname: '127.0.0.1', port: 8000, fetch: request => server.handle(request) })
```

このファイルを `server.ts` として保存し、TypeScript を直接実行できる Node.js で `node server.ts` を実行します。サーバーはローカルのポート 8000 でリクエストを待ち受けます。

## ツールを呼び出す

Streamable HTTP に対応した MCP クライアントで `http://127.0.0.1:8000/mcp` に接続します。メソッド `tools/list` でツール名 `tables` を確認したら、メソッド `tools/call` で次の入力を試します。

| 引数 | 空き時間 |
| --- | --- |
| `{"guests": 4}` | `["19:00", "20:00"]` |
| `{"guests": 6}` | `["20:00"]` |
| `{"guests": 7}` | `[]` |

表は空き時間の配列を示しています。クライアントが応答を `{ "result": [...] }` の形で表示する場合は、プロパティ `result` の中身を確認してください。

非公開データを扱う場合は、リクエストごとに[アクセス権を確認](../typescript/tools.md#3-プロパティ-enabled-でアクセスを制御する)します。

## 既存のサーバーにツールを追加する

すでに MCP サーバーを運用している場合は、接続を開始する前にメソッド `server.register()` を呼び出します。変数 `existingMcpServer` は既存のクラス `McpServer` のインスタンスです。認証、レート制限、オリジンの確認、リソース、プロンプトはホストが管理します。

```ts
server.register(existingMcpServer)
```

認可範囲ごとに登録します。登録時に表示するツールを選び、呼び出すたびに権限を再確認します。範囲が変わったら登録し直します。ホスト標準のツールと重複しない名前を使ってください。アクションのストレージファクトリーにも同じ信頼済みのコンテキストが渡ります。

## リクエストを認証する

非公開のサーバーでは [OAuth を設定して呼び出し元を検証](../typescript/authorization.md#oauth-で-mcp-サーバーを保護する)し、サービスで予約の所有者を確認します。

## ホストで変更を承認する

[承認を求めるツール](../typescript/approval.md#mcp-で承認を求める)では、ホストが確認画面を開く前に、利用者と予約に対応する次の情報を記録します。

| 記録する値 | 応答を受け取れなかったときの用途 |
| --- | --- |
| `toolId` とサーバーの `version` | 元のツールと同じ仕様で操作を復元する |
| `threadId` | 利用者と予約に対応する保存先から元の操作を取り出す |
| `actionId` | 画面に表示した変更案と実行結果を照合する |

### 応答を受け取れなかった場合

`tools/call` を再送すると、同じ予約に別の変更案が作られるおそれがあります。本人と予約へのアクセス権を再確認し、記録したスレッド ID で元の操作を復元します。

- 変更案が承認待ちなら、[最新の変更案を開いて判断を受け取ります](../typescript/approval.md#条件が変わったときに再承認を求める)。
- 実行済みなら変更案の ID を照合し、該当するレシートを表示します。
- 結果が不明な場合や ID が一致しない場合は、再送を保留して予約サービスに元の変更案の ID で問い合わせます。

[MCP サーバーのプロパティとアクセス規則](../reference/typescript-mcp.md)
