# ツール（TypeScript）

Agent Inside では、アプリの処理に説明や入出力のスキーマを加えた関数をツールと呼びます。空席を照会する関数 `tables` を例に見てみましょう。

```ts id=tools-define-tables
import { memoryStorage, tool } from '@agent-inside/core'
import { z } from 'zod'

const storage = memoryStorage()

const tables = tool({
  description: '今夜の空席を調べる',
  enabled: true,
  inputSchema: z.object({ guests: z.int().positive() }),
  outputSchema: z.array(z.string()),
  execute: ({ guests }) => guests > 6 ? [] : guests <= 4 ? ['19:00', '20:00'] : ['20:00'],
})
```

<!-- text=tools-overview -->
ここでは、関数 `tool()` に渡す各プロパティの役割と、ツールの拡張方法やテスト方法について解説します。

## ツールの基本構成

<!-- text=tools-schema -->
関数 `tool()` に渡したスキーマから、関数 `tables` の引数と戻り値の型が推論されます。冒頭の例では、プロパティ `guests` は `number` 型、戻り値は `Promise<string[]>` 型です。

<!-- text=tools-definition -->
| プロパティ | 役割 | 関数 `tables` での例 |
| --- | --- | --- |
| `description` | AI チャットや MCP クライアントにツールの用途を伝える | 「今夜の空席を調べる」と説明する |
| `enabled` | 真偽値または関数で利用条件を指定する | `true` を指定し、誰でも空席を調べられるようにする |
| `inputSchema` | 実行前に引数を検証する | 人数を表すプロパティ `guests` が正の整数かを確認する |
| `outputSchema` | 戻り値を検証する | 空き時間が文字列の配列かを確認する。空席がない場合の `[]` も有効 |
| `execute` | 検証済みの引数を受け取って処理を実行する | 4人なら `19:00` と `20:00`、6人なら `20:00` だけを返す |

## ツールの拡張

### 1. 既存の関数を再利用する

予約アプリの検索画面で、すでに空席を判定する関数 `findTables` を使っているとします。画面とツールで判定条件を別々に書くと、営業時間や人数の上限が変わるたびに両方を修正することになります。そこで既存の関数に差し替えましょう。

```ts id=tools-find-tables
function findTables(guests: number) {
  if (guests > 6) {
    return []
  }
  return guests <= 4 ? ['19:00', '20:00'] : ['20:00']
}
```

冒頭の関数 `tables` で、空き時間を判定していた部分を関数 `findTables` の呼び出しに置き換えます。

```diff id=tools-reuse-function
- execute: ({ guests }) => guests > 6 ? [] : guests <= 4 ? ['19:00', '20:00'] : ['20:00'],
+ execute: ({ guests }) => findTables(guests),
```

### 2. プロパティ `context` を使ってアプリの情報を渡す

「今夜、4人で座れますか？」という質問から人数は分かりますが、利用者が空席を照会できるかどうかはアプリが判断します。関数 `tables` には人数を渡し、認証済みの利用者情報はプロパティ `context` で別に渡します。

ログイン中の利用者の ID と権限を表す型 `Context` を定義します。変数 `context` にこの型を明示すると、利用者 ID の指定漏れや権限の書き間違いを型チェック時に検出できます。

```ts id=tools-context
type Context = {
  userId: string
  permission: 'none' | 'readonly' | 'readwrite'
}

const context: Context = {
  userId: 'U1',
  permission: 'readonly',
}
```

### 3. プロパティ `enabled` でアクセスを制御する

プロパティ `enabled` が `true` のままでは、権限が `none` の利用者でも空席を照会できます。そこで、利用者ごとに閲覧権限を判定する関数を指定します。

プロパティ `enabled` に指定した関数は、アプリが渡した `context` を引数として受け取ります。

```diff id=tools-restrict-access
  const tables = tool({
    description: '今夜の空席を調べる',
-   enabled: true,
+   enabled: (context: Context) =>
+     context.permission === 'readonly' || context.permission === 'readwrite',
    inputSchema: z.object({ guests: z.int().positive() }),
    outputSchema: z.array(z.string()),
    execute: ({ guests }) => findTables(guests),
  })
```

先ほどの利用者 U1 の権限は `readonly` なので、判定結果は `true` です。関数 `findTables` が呼び出され、4人で座れる時間が返ります。

```ts id=tools-call-with-context
const times = await tables({ guests: 4 }, { context, storage })
console.log(times) // ['19:00', '20:00']
```

権限が `none` の場合、プロパティ `enabled` に指定した関数は `false` を返します。関数 `tables` を直接呼び出すと、SDK は関数 `findTables` を実行せず、例外 `Error: Access denied` が発生します。空の配列 `[]` が返るのは、照会できたものの空席がない場合です。

## ツールのテスト

### 1. モデルを使わずにテストする

関数 `tables` を直接呼び出せば、モデルや API キーを使わずにテストできます。人数ごとに期待した空き時間が返るか確認しましょう。

```ts id=tools-test-availability
import assert from 'node:assert/strict'

assert.deepEqual(await tables({ guests: 4 }, { context, storage }), ['19:00', '20:00'])
assert.deepEqual(await tables({ guests: 6 }, { context, storage }), ['20:00'])
assert.deepEqual(await tables({ guests: 7 }, { context, storage }), [])
await assert.rejects(tables({ guests: 0 }, { context, storage }))
```

7人の場合は空席がないため、空の配列が返ります。0人の場合は人数が不正なので、例外が発生することを確認します。

### 2. アクセス制御をテストする

先ほどのテストでは、閲覧のみの権限（`readonly`）で空席を照会しました。同じ4人の問い合わせで、閲覧と変更ができる場合（`readwrite`）と、権限がない場合（`none`）も確認します。

```ts id=tools-test-permissions
const editor: Context = { ...context, permission: 'readwrite' }
const denied: Context = { ...context, permission: 'none' }

assert.deepEqual(await tables({ guests: 4 }, { context: editor, storage }), ['19:00', '20:00'])
await assert.rejects(tables({ guests: 4 }, { context: denied, storage }), {
  name: 'Error',
  message: 'Access denied',
})
```

## 複数のツールを利用する

空席に加えて、本人の予約も照会できるようにします。予約を照会する関数 `getBooking` は、関数 `tables` と同じ型 `Context` を使います。

<!-- text=tools-ownership -->
プロパティ `enabled` で閲覧権限を確認し、コールバック `execute` で予約の所有者を確認します。第2引数に型 `ToolContext<Context>` を指定すると、アプリが渡した利用者 ID を `context.userId` で参照できます。

```ts id=tools-get-booking
import type { ToolContext } from '@agent-inside/core'

const getBooking = tool({
  description: '予約 ID から人数と合計金額（ドル）を取得する',
  enabled: (context: Context) =>
    context.permission === 'readonly' || context.permission === 'readwrite',
  inputSchema: z.object({ bookingId: z.string() }),
  outputSchema: z.object({ guests: z.int(), total: z.number() }),
  execute: ({ bookingId }, { context }: ToolContext<Context>) => {
    if (context.userId !== 'U1' || bookingId !== 'B42') {
      throw new Error('予約が見つかりません')
    }
    return { guests: 2, total: 100 }
  },
})
```

関数 `tables` と関数 `getBooking` を変数 `tools` にまとめます。AI チャットや MCP で使うツール名は、それぞれ `tables` と `getBooking` です。

```ts id=tools-collect-tools
const tools = { tables, getBooking }
```

<!-- text=tools-register -->
変数 `tools` を関数 `createAgent()` や関数 `createMcpServer()` に渡すと、複数のツールを登録できます。

```ts id=tools-register-tools
const agent = createAgent({ model: openai('gpt-4.1'), tools })
const server = createMcpServer({ name: 'restaurant', version: '1', tools })
```

どちらのツールも型 `Context` を共有しているので、呼び出しごとに認証済みの利用者情報を一度渡せば、両方のツールで使えます。

<!-- text=tools-context -->
- AI チャットではメソッド `agent.run()` の第2引数に `{ context, storage }` を渡します。
- MCP ではメソッド `server.handle()` の第2引数に `{ context }` を渡します。

利用者 U1 の権限が `readonly` の場合、MCP の `tools/list` には `tables` と `getBooking` が表示されます。`none` の場合はどちらも表示されず、AI チャットでもモデルにこの2つのツールは渡されません。

## まとめ

ここでは、既存の関数 `findTables` を再利用し、入出力の検証や利用者の権限に応じたアクセス制御をツールに追加しました。また、モデルや API キーを使わずに、これらの処理をテストしました。

ツールが増えても、それぞれの処理や利用条件はツールごとに定義できます。アプリ、AI チャット、MCP のいずれから呼び出す場合も、同じ処理とテストを再利用できます。
