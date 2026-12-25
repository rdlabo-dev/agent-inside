# ストレージ（TypeScript）

関数 `memoryStorage()` を使って、メモリ上に会話の保存先を用意します。

```ts id=storage-memory
import { memoryStorage } from '@agent-inside/core'

const storage = memoryStorage()
```

Agent Inside は、このストレージに会話の履歴やエージェントの実行状態を保存します。

<!-- text=storage-conversation -->
例えば、[空席を照会するエージェント](README.md#2-チャットでツールを使う)に「今夜、4人で座れますか？」と質問し、同じ会話（スレッド）で「6人なら？」と続けてみましょう。

```ts id=storage-conversation
const messages = ['今夜、4人で座れますか？', '6人なら？']

let threadId: string | undefined

for (const message of messages) {
  const reply = await agent.run(message, {
    storage,
    threadId,
  })
  threadId = reply.threadId

  if (reply.status === 'completed') {
    console.log(reply.output)
  }
}
```

2回目の質問でエージェントが今夜の空席についての話だと判断できたのは、前の質問と回答がストレージに保存されていたからです。

質問から回答までのやり取りをターンと呼びます。ここでは、この2回のターンを例に、ストレージの仕組みと、アプリの要件に応じた保存先や保存形式の選び方を解説します。

## ストレージの基本構成

冒頭の例でメソッド `agent.run()` に渡している変数 `storage` は、インターフェース [`ThreadStorage`](../reference/typescript-storage.md#threadstorage) を実装したオブジェクトです。

このインターフェースを実装していれば、保存先や保存形式を変更してもメソッド `agent.run()` の呼び出し方は変わりません。

| 非同期メソッド | 役割 | 完了時に受け取る値 |
| --- | --- | --- |
| `load(id)` | スレッド ID をもとに会話の履歴と実行状態を読み込む | 型 `Thread` の値。スレッドがなければ `undefined` |
| `save(id, thread, added)` | スレッドの状態と新しいメッセージをまとめて保存する | 保存できたら `true`、更新が競合したら `false` |

どちらのメソッドも SDK が自動で呼び出します。冒頭の例では、SDK が最初の質問と回答をメソッド `save()` で保存します。「6人なら？」という質問を受け取ると、メソッド `load()` で同じスレッドを読み込み、回答後にメソッド `save()` で更新します。

スレッドのバージョンは、保存に成功するたびに1ずつ増えます。この例では最初の回答後に1、次の回答後に2になります。

プロパティ `context` に利用者 ID を指定しても、読み書きできるスレッドは自動では制限されません。アプリ側で利用者のアクセス権を確認し、読み書きできる範囲を制限してください。

## 保存形式を選ぶ

会話が長くなると、SDK は[古いやり取りを要約してモデルに渡す履歴を圧縮する](../reference/context.md#長い会話)ことがあります。例えば、冒頭の「今夜、4人で座れますか？」が要約されたあとも、アプリのチャット画面には元の質問をそのまま表示したい場合があります。

圧縮後も過去の発言を原文のまま残す必要があるかどうかで、保存形式を選びます。

| 保存形式 | 保存する単位 | 履歴を圧縮したあと |
| --- | --- | --- |
| [スナップショット](#スレッドのスナップショットを保存する) | スレッド全体を1件として保存する | 最新の状態で上書きすると、要約された発言の原文は失われる |
| [正規化](#スレッドとメッセージを正規化して保存する) | スレッドの状態と個々のメッセージを別々に保存する | メッセージを追記しておけば、要約された発言の原文も検索できる |

どちらの形式でも、メソッド `load()` は型 `Thread` の値を返します。例えば SQLite では、スナップショットを1行に保存する方法と、正規化して複数のテーブルに保存する方法のどちらも選べます。

### スレッドのスナップショットを保存する

会話の継続が目的なら、メソッド `save()` の引数 `thread` に含まれる実行状態とメッセージをまとめて保存します。この時点のスレッド全体をスナップショットと呼びます。新しいメッセージも含まれているので、引数 `added` を別に保存する必要はありません。

実行環境に合わせて、スナップショットの保存先を選びます。

| 関数 | 保存先 | 主な用途 |
| --- | --- | --- |
| [`memoryStorage()`](#メモリに保存する) | メモリ | ローカル開発やテスト |
| [`redisStorage()`](#redis--valkey-に保存する) | Redis / Valkey | 複数のサーバーで会話を共有するアプリ |
| [`durableStorage()`](#cloudflare-durable-objects-に保存する) | Cloudflare Durable Objects | Durable Object 内でエージェントを実行するアプリ <!-- feature=storage-durable-objects --> |
| [`webStorage()`](#ブラウザーの-indexeddb-に保存する) | IndexedDB | ブラウザー上で完結するデモ <!-- feature=storage-indexeddb --> |

#### メモリに保存する

関数 `memoryStorage()` を呼び出すたびに、メモリ上に新しい保存先が作られます。会話を続けるには、最初の質問で使ったストレージのインスタンスを次の質問でも使ってください。

プロセスが終了すると、メモリ上の会話は失われます。サーバーレス環境など、リクエストごとに異なるプロセスで実行される可能性がある場合は、Redis などの共有できる保存先を使います。

#### Redis / Valkey に保存する

<!-- text=storage-redis -->
Redis と Valkey のどちらでも、関数 [`redisStorage()`](../../examples/storage/README.md#redis-and-valkey) を使います。変数 `client` には接続済みのクライアントを用意し、プロパティ `prefix` には認証済みの利用者 ID を含めます。

```diff id=storage-redis
- import { memoryStorage } from '@agent-inside/core'
+ import { redisStorage } from '@agent-inside/core/redis'

- const storage = memoryStorage()
+ const userId = 'U1' // 認証済みの利用者 ID
+ const storage = redisStorage(client, { prefix: `user:${userId}` })
```

利用者 U1 の場合、キーは `user:U1:<スレッド ID>` になります。サーバー A で4人の空席を照会したあと、サーバー B で同じ接頭辞とスレッド ID を使って「6人なら？」と質問すると、先ほどの会話を引き継げます。

メモリ上の会話は新しい保存先に自動で移行されません。Redis / Valkey の再起動後も会話を残す場合は、永続化の設定を確認してください。

#### Cloudflare Durable Objects に保存する

<!-- feature=storage-durable-objects -->

Durable Object の中でエージェントを実行する場合は、関数 [`durableStorage()`](../../examples/storage/README.md#cloudflare-durable-objects) に、そのオブジェクトの保存先を渡します。変数 `ctx` は Durable Object のコンストラクターが受け取る第1引数です。

```diff id=storage-durable-objects
- import { memoryStorage } from '@agent-inside/core'
+ import { durableStorage } from '@agent-inside/core'

- const storage = memoryStorage()
+ const storage = durableStorage(ctx.storage)
```

例えば、利用者ごとに Durable Object を割り当てる場合、最初の「今夜、4人で座れますか？」も、続く「6人なら？」も同じ Durable Object に送ります。

関数 `durableStorage()` は、スレッドのバージョンの照合と更新を1つのトランザクションで行います。Cloudflare Workers KV はこの処理に必要な整合性を保証できないため、保存先に指定できません。

#### ブラウザーの IndexedDB に保存する

<!-- feature=storage-indexeddb -->

ブラウザーで動かすデモで、ページを再読み込みしたあとも会話を残したい場合は、関数 [`webStorage()`](../../examples/storage/README.md#browser-demos) を使います。

```diff id=storage-indexeddb
- import { memoryStorage } from '@agent-inside/core'
+ import { webStorage } from '@agent-inside/core'

- const storage = memoryStorage()
+ const storage = webStorage({ prefix: 'restaurant-demo' })
```

同じブラウザーで同じオリジンのページを開き、同じ接頭辞とスレッド ID を指定すると、別のタブからも会話を続けられます。

ブラウザーに保存したデータは利用者が書き換えられます。デモには架空の予約データを使い、予約の変更も模擬処理に限定してください。

### スレッドとメッセージを正規化して保存する

例えば予約アプリでは、利用者ごとに会話を一覧表示する場合と、予約ごとに過去のやり取りを表示する場合で、スレッドに紐づける情報が変わります。

テーブルやカラムはアプリの要件や既存のデータ構造に合わせて設計するため、SDK には正規化用の共通の保存関数はありません。アプリ側で、設計したテーブルに合わせてインターフェース `ThreadStorage` を実装します。

冒頭の2回のターンを終えた時点で、[SQLite の実装例](#sqlite-での実装例)にどのようなレコードが残るかを見てみましょう。ここではスレッド ID を `T1` と略し、一部のカラムを省略しています。

テーブル `agent_inside_threads` には、利用者 U1 のスレッドが1件あります。まだ履歴を圧縮していないので、カラム `compression` は `NULL` です。

| thread_id | user_id | version | compression |
| --- | --- | ---: | --- |
| T1 | U1 | 2 | `NULL` |

テーブル `agent_inside_messages` には、同じスレッド ID を持つメッセージが4件あります。カラム `added_version` は、そのメッセージが追加されたときのスレッドのバージョンです。

| thread_id | message_id | role | content | added_version |
| --- | ---: | --- | --- | ---: |
| T1 | 1 | user | 今夜、4人で座れますか？ | 1 |
| T1 | 2 | assistant | 19時と20時に空席があります。 | 1 |
| T1 | 3 | user | 6人なら？ | 2 |
| T1 | 4 | assistant | 6名様なら20時に空席があります。 | 2 |

#### インターフェース `ThreadStorage` を実装する

「6人なら？」と質問したときの読み書きを追ってみましょう。

メソッド `load()` は、スレッド T1 の実行状態とバージョン1で有効なメッセージを読み込みます。この時点では、メッセージ ID が1と2の質問と回答だけが[型 `Thread` の値](../reference/typescript-storage.md#スレッドのフィールド)に含まれます。

回答が生成されると、SDK は次の引数でメソッド `save()` を呼び出します。

<!-- text=storage-save -->
| 引数 | 内容 |
| --- | --- |
| `id` | スレッド ID の `T1` |
| `thread` | 更新後の実行状態とメッセージ4件を含むスレッド。プロパティ `version` は保存前の1 |
| `added` | メッセージ ID が3と4の「6人なら？」とその回答 |

プロパティ `thread.messages` の4件をすべて追加しようとすると、最初の2件のメッセージ ID が既存の行と重複します。スレッドのバージョンを2に進め、引数 `added` の2件だけを追加すると、先ほどの表の状態になります。

古い発言が要約されてプロパティ `thread.messages` から外れたら、カラム `removed_version` にそのときのバージョンを記録します。メソッド `load()` ではその発言を読み込み対象から外し、アプリからは引き続き原文を検索できます。

#### 同時更新による競合を防ぐ

2つのリクエストが同じスレッドのバージョン1を読み込んだとします。先に保存したリクエストがバージョンを2に進めると、もう一方はバージョン1の内容をもとに更新しようとします。

古い情報で上書きしないように、メソッド `save()` ではバージョンの照合と更新、メッセージの追加を1つのトランザクションで行います。

- 初回は、受け取ったバージョンが0で、スレッドがまだ存在しない場合だけ作成します。
- 更新時は、保存済みのバージョンと受け取ったバージョンが一致する場合だけ更新します。
- 保存に成功したらバージョンを1つ進めてコミットし、`true` を返します。競合したら何も書き込まずに `false` を返します。

この例では、後から保存しようとしたリクエストでメソッド `agent.run()` が例外 `AgentError` を投げ、プロパティ `reason` が `thread_conflict` になります。[最新の状態を確認](agent.md#停止したターンに対処する)してから次の操作を決めます。ストレージの障害は、メソッド `save()` から例外として呼び出し元に伝えます。

#### メッセージが増えない場合も保存する

利用者が「予約を4人に変更してください」と新しい会話を始めます。最初の承認前に料金が200ドルから220ドルに上がり、利用者は新しい変更案を承認します。SDK はメソッド `save()` を4回呼び出します。

| 保存のタイミング | 保存前のバージョン | `thread.messages` の ID | `added` の ID | 保存後のバージョン |
| --- | ---: | --- | --- | ---: |
| 200ドルの変更案を表示 | 0 | [1] | [1] | 1 |
| 改定後の220ドルの変更案を表示 | 1 | [1] | [] | 2 |
| 承認後、予約を更新するリクエストを1つに確定 | 2 | [1] | [] | 3 |
| 予約の更新結果を記録 | 3 | [1, 2] | [2] | 4 |

2回目と3回目は、引数 `added` が空でもスレッドの状態とバージョンを更新します。ここで保存を省くと、変更後の料金や、どのリクエストが予約を更新するかが記録されません。

#### SQLite での実装例

[MySQL](../../examples/storage/mysql.ts) や [PostgreSQL](../../examples/typescript/serverless-nestjs/src/assistant/postgres.ts) でも、アプリのテーブルに合わせてメソッド `load()` と `save()` を実装します。ここでは SQLite を例に、正規化した保存先に切り替えてみましょう。

<!-- text=storage-sqlite -->
[ファイル `sqlite.ts`](../../examples/storage/sqlite.ts) をアプリのコードと同じディレクトリに置き、次のように読み込みます。

```diff id=storage-sqlite
- import { memoryStorage } from '@agent-inside/core'
+ import { DatabaseSync } from 'node:sqlite'
+ import { sqliteStorage } from './sqlite'

- const storage = memoryStorage()
+ const db = new DatabaseSync('chat.sqlite')
+ const userId = 'U1' // 認証済みの利用者 ID
+ const storage = sqliteStorage(db, userId)
```

<!-- text=storage-sqlite-owner -->
関数 `sqliteStorage()` が返す保存先では、利用者 ID とスレッド ID の両方が一致する行だけを読み書きします。

冒頭の例を実行したあと、メソッド `db.close()` で接続を閉じてみましょう。同じファイルを開き直し、同じ利用者 ID で保存先を作ると、メソッド `load()` に先ほどのスレッド ID を渡して4件のメッセージを読み込めます。

[SQLite の実装例でスレッドとメッセージの保存方法を見る](../examples/typescript-storage.md)

## まとめ

会話を続けるには、SDK が提供する関数でスレッドのスナップショットを保存できます。履歴の圧縮後も過去の発言を検索したい場合は、スレッドとメッセージを正規化して保存します。

ストレージには会話の履歴に加えて、エージェントの実行状態も保存されます。[予約の変更に利用者の承認を求める場合](approval.md)は、利用者がアプリを閉じても、保存した変更案を取り出して処理を再開できます。
