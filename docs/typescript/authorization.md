# MCP の認証と認可（TypeScript）

[ツールのページ](tools.md#複数のツールを利用する)では、利用者 U1 が予約 B42 の人数と料金を確認できるようにしました。MCP クライアントから同じ予約を照会するとき、サーバーはどのように利用者を特定するのでしょうか。

利用者の本人確認はアプリの認証基盤が担います。MCP サーバーでは、アクセストークンを検証し、認証済みの利用者がどの予約を参照できるかをアプリの権限情報から判断します。

## ホストの責務

すでにアプリ側でリクエストを認証し、アクセス権を確認している場合は、リクエストごとに最新の権限を取得し、[型 `Context`](tools.md#2-プロパティ-context-を使ってアプリの情報を渡す) の値をメソッド `server.handle()` に渡します。

関数 `getBooking` のプロパティ `enabled` は予約の閲覧権限を確認し、コールバック `execute` は予約の所有者を確認します。予約 ID を知っているだけでは他の利用者の予約を照会できません。

## OAuth

OAuth で [MCP サーバー](../examples/typescript-mcp.md)を保護する場合は、パッケージ `@agent-inside/auth` の関数 `protectMcp()` を使います。

```sh
npm install @agent-inside/auth
```

関数 `protectMcp()` の第1引数には、公開するエンドポイントとトークンの検証方法を指定します。

| プロパティ | 型 | 必須 | 既定値 | 説明 |
| --- | --- | --- | --- | --- |
| `resource` | URL | はい | — | 公開する HTTPS の MCP エンドポイント。 |
| `issuer` | URL | はい | — | 信頼する HTTPS 認可サーバー。 |
| `verifier` | OAuthTokenVerifier | はい | — | Bearer トークンを検証するオブジェクト。 |
| `scopes` | string[] | いいえ | `[]` | アクセスに必要なスコープ。 |

アプリ側でトークンの検証を担当するオブジェクト `verifier` と、検証済みの情報から利用者と権限を取得する関数 `resolveGuest()` を用意します。ここでは、[ツールのページ](tools.md#複数のツールを利用する)で定義した型 `Context` とオブジェクト `tools` を使います。

```ts
import { protectMcp } from '@agent-inside/auth'
import { createMcpServer } from '@agent-inside/mcp'
import { resolveGuest, verifier } from './auth'

const server = createMcpServer({ name: 'restaurant', version: '1', tools })

const fetch = protectMcp({
  resource: new URL('https://example.org/mcp'),
  issuer: new URL('https://login.example.org/oauth'),
  verifier,
  scopes: ['booking'],
}, async (request, identity) => {
  const context: Context = await resolveGuest(identity)
  return server.handle(request, { context })
})
```

検証器 `verifier` は署名検証またはイントロスペクションを行い、発行者と有効期限を確認します。トークンから取得したリソースとスコープを返し、対象を示す `audience` が欠けている場合に期待値で補わないでください。MCP SDK がリソースと必須スコープを照合します。

第2引数のハンドラーには、生のトークンを除いた本人情報が引数 `identity` に渡されます。利用者を特定できない場合は個人の予約へのアクセスを拒否します。トークンはツールの引数や会話履歴、モデルの入力に含めません。

## 公開 URL を設定する

変数 `fetch` に代入したハンドラーに、公開 URL の `/mcp` とメタデータのパスを割り当てます。関数 `protectMcp()` はリクエスト URL をプロパティ `resource` と照合します。プロキシ経由では信頼できる公開オリジンから Fetch の URL を組み立て、元の `Origin` ヘッダーを維持します。

公開時はホスト側でリクエストの頻度と入力を検証し、ツールの出力には利用者に公開できるフィールドだけを含めます。

## デプロイ後の確認

| 確認項目 | 期待する応答 |
| --- | --- |
| `/.well-known/oauth-protected-resource/mcp` | 公開 MCP リソースのメタデータ |
| 別の audience 向けのトークン | 401 |
| 有効だが予約スコープのないトークン | 403 |

| 許可されていない Origin | 403 |
| 予約の閲覧権限がない利用者 | ツール一覧に関数 `getBooking` が表示されず、直接指定しても実行できない |

[トークンの検証とメタデータのテスト](../../test/auth.mjs)も参照してください。
