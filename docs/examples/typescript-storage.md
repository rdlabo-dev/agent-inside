# SQLite に会話を保存する（TypeScript）

会話が要約されたあとも、発言の原文を検索できるようにします。[ファイル `sqlite.ts`](../../examples/storage/sqlite.ts) をアプリと同じディレクトリに置き、メモリ上の保存先を次のコードに置き換えます。

```ts
import { DatabaseSync } from 'node:sqlite'
import { sqliteStorage } from './sqlite'

const db = new DatabaseSync('chat.sqlite')
const userId = 'U1' // 認証済みの利用者 ID
const storage = sqliteStorage(db, userId)
```

関数 `sqliteStorage()` はテーブルを作成し、インターフェース [`ThreadStorage`](../reference/typescript-storage.md#threadstorage) を実装したオブジェクトを返します。ここからは、[2往復の会話](../typescript/storage.md)を保存して読み込むときにメソッド `save()` と `load()` が実行する SQL を見ていきます。

## テーブルを設計する

以下の2テーブルは設計例です。同じフィールドを既存テーブルに対応付けることもできます。

スレッドの主キーは SDK が生成するグローバルに一意の `thread_id` です。所有者の `user_id` はスレッド行だけに保存します。各メッセージは `thread_id` でスレッドを参照するため、別々の会話で `message_id` をどちらも1から始められます。

利用者が複数の予約を持つこともあります。承認と復元も含め、毎回スレッドが対象の予約に属するか確認します。利用者 ID がテナント内でのみ一意ならスレッドに `tenant_id` も保存し、読み込みと更新のたびに両 ID を確認します。

| テーブル例 | アプリが保存する内容 |
| --- | --- |
| `agent_inside_threads` | 主キーは `thread_id`。各行に `user_id`、`state`、`version` と任意の圧縮用の要約を保存。 |
| `agent_inside_messages` | 主キーは `(thread_id, message_id)`。各行に役割、本文、会話に加わったバージョンと外れたバージョンを保存。 |

他のデータベースを使う場合も、実装例と[セットアップ手順](../../examples/storage/README.md#your-own-repository)を参照してください。

| データベース | リポジトリの実装例 | スキーマの例 |
| --- | --- | --- |
| PostgreSQL | [pg](../../examples/typescript/serverless-nestjs/src/assistant/postgres.ts) | [threads.sql](../../examples/typescript/serverless-nestjs/threads.sql) |
| MySQL | [mysql2](../../examples/storage/mysql.ts) | [mysql.sql](../../examples/storage/mysql.sql) |
| SQLite | [node:sqlite](../../examples/storage/sqlite.ts) | サンプル内で作成 |

## スレッドと新しいメッセージを保存する

初回の保存ではスレッドのバージョンが0です。メソッド `save()` は `BEGIN IMMEDIATE` でトランザクションを開始し、バージョン1のスレッドを作ります。同じ ID がすでに存在する場合は何も書き込まずにトランザクションを終了し、`false` を返します。

```sql
INSERT INTO agent_inside_threads (user_id, thread_id, state, version, compression)
VALUES (?, ?, ?, 1, ?)
ON CONFLICT(thread_id) DO NOTHING;
```

同じトランザクション内で引数 `added` の各メッセージにつき次の文を1回実行します。スレッド ID、メッセージ ID、役割、原文、新しいバージョン（初回は1）をバインドします。

```sql
INSERT INTO agent_inside_messages
  (thread_id, message_id, role, content, added_version, removed_version)
VALUES (?, ?, ?, ?, ?, NULL);
```

すべての挿入に成功してからコミットします。途中で例外が発生した場合はロールバックし、例外を呼び出し元に返します。

2回目以降は、同じくトランザクション内で次の文を実行します。新しい状態、要約（なければ `NULL`）、認証済みの利用者 ID、スレッド ID、読み込んだバージョンをバインドします。

```sql
UPDATE agent_inside_threads
SET state = ?, compression = ?, version = version + 1
WHERE user_id = ? AND thread_id = ? AND version = ?;
```

一致する行がなければ、何も更新せずに `false` を返します。一致したら有効な範囲から外れたメッセージに印を付けます。新しいバージョン、更新したスレッド ID、残ったメッセージ ID の JSON 配列（例 `[3,4]`）をバインドします。

```sql
UPDATE agent_inside_messages
SET removed_version = ?
WHERE thread_id = ? AND removed_version IS NULL
  AND message_id NOT IN (SELECT value FROM json_each(?));
```

先ほどの `INSERT` で新しいメッセージを挿入してコミットします。引数 `added` が空でもスレッドの更新をコミットします。

例えばバージョン3でメッセージ1と2を要約すると、両行が `removed_version = 3` になります。バージョン2をすでに取得した読み手は引き続き両メッセージを読めます。バージョン3を開いた読み手は要約と残りの原文を取得します。

## 有効なメッセージとスレッドの状態を読み込む

メソッド `agent.restore()` が会話を復元するとき、SQLite アダプターのメソッド `load()` は次の順で保存済みの行を読み込みます。

まず認証済みの利用者 ID と指定されたスレッド ID でスレッドを検索します。行がなければ `undefined` を返して終了します。あれば結果を `row` として保持します。

```sql
SELECT state, version, compression
FROM agent_inside_threads
WHERE user_id = ? AND thread_id = ?;
```

次に、読み込んだバージョンで有効だったメッセージを取得します。同じ利用者 ID とスレッド ID をバインドし、両方のバージョンの照合に `row.version` を渡します。2つのクエリの間に別のリクエストが新しいバージョンを保存しても、スレッドとメッセージの整合性を維持できます。

```sql
SELECT message_id, role, json_quote(content) AS content
FROM agent_inside_messages
JOIN agent_inside_threads USING (thread_id)
WHERE user_id = ? AND thread_id = ?
  AND added_version <= ?
  AND (removed_version IS NULL OR removed_version > ?)
ORDER BY message_id;
```

NUL 文字を含むメッセージも Node.js で最後まで読めるよう、クエリで `json_quote` を使います。引用されたテキストは `JSON.parse` でデコードします。

最後に `row` と2番目のクエリで取得した順序どおりのメッセージ（`rows`）を合わせてスレッドを復元します。次は上記の列名をそのまま使った対応例です。[sqlite.ts](../../examples/storage/sqlite.ts) では `messageId` に SQL の別名を使い、不正な要約を省略扱いにします。

```ts
const thread = {
  state: row.state,
  version: row.version,
  messages: rows.map(m => ({
    messageId: Number(m.message_id),
    role: m.role,
    content: JSON.parse(m.content),
  })),
  ...(row.compression == null ? {} : { compression: JSON.parse(row.compression) }),
}
```

メッセージの件数と保存回数は一致するとは限りません。スレッドのバージョンには必ず `row.version` を使います。

圧縮に成功するとメソッド `load()` は要約対象の最後のメッセージより後の原文だけを返します。要約なしで古いメッセージが会話から外れることもあるため、サンプルでは保存したバージョンを使って選びます。例えば圧縮に失敗して履歴が短くなったり、新しいリクエストが期限切れの変更案を置き換えたりする場合があります。

アプリは別途アーカイブ全体を検索できます。メソッド `agent.restore()` は保持中の会話と最新の結果を返します。

## アーカイブをページごとに読む

履歴画面ではメソッド `load()` とは別にアーカイブを検索します。毎回予約へのアクセス権を確認します。認証済みの利用者 ID、スレッド ID、現在のページの最小メッセージ ID をバインドします。最初のページではカーソル条件を省きます。

```sql
SELECT message_id, role, json_quote(content) AS content
FROM agent_inside_messages
JOIN agent_inside_threads USING (thread_id)
WHERE user_id = ? AND thread_id = ? AND message_id < ?
ORDER BY message_id DESC
LIMIT 20;
```

引用された本文を `JSON.parse` でデコードします。各ページの順序を反転して表示します。アーカイブには現在のスレッドから外れたメッセージも含まれます。両テーブルに同じ保管・削除規則を適用します。
