# ストレージアダプター（TypeScript）

各関数はインターフェース [`ThreadStorage`](typescript-storage.md#threadstorage) を実装したオブジェクトを返します。メソッド `agent.run()` の第2引数でプロパティ `storage` に指定すると、スレッドごとに最新のスナップショットを保存します。

| 保存先 | 呼び出し方 | インポート元 |
| --- | --- | --- |
| メモリ | [`memoryStorage()`](#memorystorage) | `@agent-inside/core` |
| Redis / Valkey | [`redisStorage(client, options?)`](#redisstorage) | `@agent-inside/core/redis` |
| Cloudflare Durable Objects | [`durableStorage(store, options?)`](#durablestorage) | `@agent-inside/core` |
| IndexedDB | [`webStorage(options?)`](#webstorage) | `@agent-inside/core` |

## 保存キーの設定

メモリ以外の3つの関数では、引数 `options` にオブジェクト `{ prefix?: string }` を指定できます。既定値は `{}` です。

| プロパティ `prefix` | 保存キー |
| --- | --- |
| 省略（既定値 `'agent-inside'`） | `agent-inside:<スレッド ID>` |
| `'user:U1'` | `user:U1:<スレッド ID>` |
| 空文字列 `''` | `<スレッド ID>` |

利用者ごとに保存先を分ける場合は、アプリが認証済みの利用者情報から接頭辞を決めます。同じスレッドを読み込むときも同じ接頭辞を指定してください。

## `memoryStorage()`

引数はありません。呼び出すたびに新しい `Map` が作られます。単一プロセス内で、同じ利用者の会話には同じインスタンスを使います。プロセスが終了するとデータは失われます。

## `redisStorage()`

第1引数 `client` は必須です。メソッド `eval(script, { keys, arguments })` を持つ接続済みの `node-redis` クライアントを渡します。第2引数には[保存キーの設定](#保存キーの設定)を指定できます。

```ts
import { redisStorage } from '@agent-inside/core/redis'

const storage = redisStorage(client, { prefix: 'user:U1' })
```

読み込みと保存の両方で Lua スクリプトを実行します。スクリプトを実行できる書き込み可能なプライマリに接続します。[Redis / Valkey の接続例](../../examples/storage/README.md#redis-and-valkey)を参照してください。

## `durableStorage()`

第1引数 `store` は必須です。Durable Object 内で、メソッド `get()` と `transaction()` を備えた `ctx.storage` を渡します。第2引数には[保存キーの設定](#保存キーの設定)を指定できます。

```ts
import { durableStorage } from '@agent-inside/core'

const storage = durableStorage(ctx.storage)
```

バージョンの照合と更新は1つのトランザクションで行います。同じスレッドへのリクエストは[同じ Durable Object](../../examples/storage/README.md#cloudflare-durable-objects)に送ります。

## `webStorage()`

第1引数には[保存キーの設定](#保存キーの設定)を指定できます。IndexedDB のデータベース `agent-inside:threads` にあるオブジェクトストア `threads` を使います。IndexedDB がない環境では関数の呼び出し時に例外 `Error: IndexedDB is unavailable` が発生します。

ブラウザーの利用者がスナップショットを閲覧、変更できるため、[架空のデータを扱うデモ](../../examples/storage/README.md#browser-demos)に限って使用します。
