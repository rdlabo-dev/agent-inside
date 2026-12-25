# MCP の認証と認可（TypeScript）

MCP サーバーで空席と予約の両方を照会できるようにします。空席はサーバーに接続できる全員に、予約は予約した本人だけに公開します。

MCP クライアントから「予約 B42 は何人ですか？」と聞かれたとき、サーバーはどのように利用者を特定し、アクセス権を確認すればよいでしょうか。

## 認証と認可の基本構成

リクエストを送った利用者が誰かを確かめるのが認証です。その利用者にどの操作を許可するかを決めるのが認可です。

| 確認すること | 確認する場所 | 予約 B42 の例 |
| --- | --- | --- |
| 誰からの依頼か | アプリの認証基盤 | 認証済みの識別子から利用者 U1 を特定する |
| 予約を照会できるか | ツールのプロパティ `enabled` | U1 に予約の閲覧権限があるか確認する |
| この予約を見せてよいか | ツールのコールバック `execute` | 予約 B42 の所有者が U1 か確認する |

すでにアプリでリクエストを認証している場合は、認証済みの利用者情報をツールに渡すところまでで実装できます。OAuth のアクセストークンを受け取る場合は、同じ処理の前に[トークンの検証](#oauth-で-mcp-サーバーを保護する)を加えます。

## 認証済みの利用者情報をツールに渡す

### 利用者を特定する

[空席を照会する関数 `tables`](README.md#ツールを定義する)はそのまま使い、MCP サーバーの作成部分を置き換えます。

関数 `resolveGuest()` は、アプリが信頼する認証基盤で検証済みの識別子を受け取り、利用者 ID と現在の権限を返します。ここでは、アプリの利用者データベースの代わりに3人分のデータを用意します。

```ts id=authorization-resolve-guest
type Context = {
  userId: string
  permission: 'none' | 'readonly' | 'readwrite'
}

const guests = new Map<string, Context>([
  ['guest-1', { userId: 'U1', permission: 'readonly' }],
  ['guest-2', { userId: 'U2', permission: 'readonly' }],
  ['guest-3', { userId: 'U3', permission: 'none' }],
])

function resolveGuest(subject: unknown): Context | undefined {
  return typeof subject === 'string' ? guests.get(subject) : undefined
}
```

### 利用できるツールを制限する

予約を照会する関数 `getBooking` には、閲覧権限があるときだけ `true` を返す関数 `canRead` をプロパティ `enabled` に指定します。

```ts id=authorization-can-read
function canRead(context: Context) {
  return context.permission === 'readonly' || context.permission === 'readwrite'
}
```

利用者 U3 の場合、MCP のメソッド `tools/list` に表示されるのは関数 `tables` だけです。メソッド `tools/call` で関数 `getBooking` を直接指定しても実行できません。

### 予約の所有者を確認する

利用者 U1 と U2 はどちらも閲覧権限を持っています。本人の予約だけを返すために、クライアントが指定した予約 ID と、サーバーが特定した利用者 ID の両方で予約を検索します。

```ts id=authorization-get-booking
import type { ToolContext } from '@agent-inside/core'
import { createMcpServer } from '@agent-inside/mcp'

const bookings = [{ id: 'B42', userId: 'U1', guests: 2, total: 100 }]

const getBooking = tool({
  description: '本人の予約の人数と合計金額（ドル）を確認する',
  enabled: canRead,
  inputSchema: z.object({ bookingId: z.string() }),
  outputSchema: z.object({ guests: z.int(), total: z.number() }),
  execute({ bookingId }, { context }: ToolContext<Context>) {
    const booking = bookings.find(b => b.id === bookingId && b.userId === context.userId)
    if (!booking) {
      throw new Error('予約が見つかりません')
    }
    return { guests: booking.guests, total: booking.total }
  },
})

const tools = { tables, getBooking }
const server = createMcpServer({ name: 'restaurant', version: '1', tools })
```

<!-- text=authorization-middleware -->
アプリの認証処理を通過したリクエストごとに、関数 `handleAuthenticated()` にリクエストと検証済みの識別子を渡します。利用者 ID や権限をツールの引数から受け取ると、呼び出し元が別の利用者を指定できてしまいます。

```ts id=authorization-authenticated-request
async function handleAuthenticated(request: Request, subject: unknown) {
  const context: Context | undefined = resolveGuest(subject)
  if (!context) {
    return new Response(null, { status: 403 })
  }
  return server.handle(request, { context })
}
```

識別子が `guest-1` なら、予約 B42 は2人分で合計100ドルだと分かります。`guest-2` で同じ予約を指定すると、該当する予約が見つからず、人数も料金も返りません。

## OAuth で MCP サーバーを保護する

<!-- text=authorization-install -->
外部の AI アプリケーションからアクセストークンを受け取る場合は、パッケージ `@agent-inside/auth` の関数 `protectMcp()` を使います。

```sh id=authorization-install-auth
npm install @agent-inside/auth
```

### アクセストークンを検証する

トークンの検証はアプリの認証基盤に合わせて実装します。ここでは、アプリのモジュール `./auth` がインターフェース `OAuthTokenVerifier` を実装したオブジェクト `verifier` を公開しているとします。

<!-- text=authorization-verifier -->
メソッド `verifier.verifyAccessToken(token)` は Bearer トークンを受け取り、署名検証またはイントロスペクションを行います。信頼する発行者と有効期限を確認し、無効なトークンは拒否します。検証に成功した場合の戻り値を見てみましょう。

<!-- text=authorization-claims -->
| プロパティ | この例で返す値 |
| --- | --- |
| `token` | 検証したアクセストークン |
| `clientId` | 外部の AI アプリケーションのクライアント ID |
| `resource` | トークンの対象を表す `new URL('https://example.org/mcp')` |
| `scopes` | 付与されたスコープ `['booking']` |
| `expiresAt` | 有効期限を表す UNIX 時刻（秒） |
| `extra` | 検証済みの利用者の識別子を含む `{ sub: 'guest-1' }` |

対象のリソースやスコープは検証結果から取得します。トークンに対象を示す `audience` がない場合は、期待する URL で補わずに拒否してください。

### 認証済みの利用者情報を取得する

<!-- text=authorization-scopes -->
関数 `protectMcp()` はトークンの対象と必要なスコープを照合し、生のトークンを除いた検証結果をハンドラーに渡します。プロパティ `clientId` はクライアントを識別する値です。利用者の特定には、検証器が `extra.sub` に格納した値を使います。

```ts id=authorization-protect-mcp
import { protectMcp } from '@agent-inside/auth'
import { verifier } from './auth'

const fetch = protectMcp({
  resource: new URL('https://example.org/mcp'),
  issuer: new URL('https://login.example.org/oauth'),
  verifier,
  scopes: ['booking'],
}, async (request, identity) => {
  return handleAuthenticated(request, identity.extra?.sub)
})
```

### MCP サーバーに接続する

<!-- text=authorization-resource -->
MCP クライアントの接続先にプロパティ `resource` と同じ URL を指定します。クライアントは認可サーバーから取得したアクセストークンを `Authorization` ヘッダーに付けてリクエストを送ります。トークンをツールの引数や会話履歴、モデルの入力に含めないでください。

この例のスコープ `booking` はエンドポイント全体に必要です。空席照会を認証なしでも公開する場合は、関数 `tables` だけを登録したサーバーを別の URL に割り当てます。

## 公開 URL を設定する

<!-- text=authorization-paths -->
変数 `fetch` に代入したハンドラーに、次の2つのパスを割り当てます。

- `/mcp` で MCP リクエストを受け付けます。
- `/.well-known/oauth-protected-resource/mcp` でリソースと認可サーバーの情報を返します。

<!-- text=authorization-host -->
関数 `protectMcp()` はリクエスト URL を公開 URL と照合します。プロキシ経由では信頼できる公開オリジンからリクエスト URL を組み立て、元の `Origin` ヘッダーを維持します。リクエストの頻度や入力サイズはアプリ側で制限します。

## デプロイ後の動作を確認する

MCP クライアントで接続先を `https://example.org/mcp` に設定し、利用者を切り替えてみましょう。メソッド `tools/list` で一覧を取得し、メソッド `tools/call` で関数 `getBooking` に `{ "bookingId": "B42" }` を渡します。

<!-- text=authorization-checks -->
| 確認項目 | 期待する結果 |
| --- | --- |
| メタデータのパスを GET で取得する | 公開リソースと認可サーバーの URL が返る |
| トークンがない、または別のリソース向け | 401 |
| 有効なトークンにスコープ `booking` がない | 403 |
| 有効なトークンでも利用者を特定できない | 403 |
| 認証済みのリクエストに別のオリジンの `Origin` ヘッダーがある | 403 |
| U1 が予約 B42 を照会する | 2人、合計100ドル |
| U2 が予約 B42 を照会する | ツールエラーになり、予約情報は返らない |
| U3 がツール一覧を取得する | 関数 `tables` だけが表示される |

[トークンの検証とメタデータのテスト](../../test/auth.mjs)も参照してください。

## まとめ

MCP サーバーでは、認証済みの利用者情報をプロパティ `context` でツールに渡します。関数 `getBooking` で閲覧権限と予約の所有者を確認することで、既存の認証基盤を使う場合も OAuth を使う場合も、本人の予約だけを照会できるようになりました。
