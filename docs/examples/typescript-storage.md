# SQLite に会話を保存する（TypeScript）

[ストレージのページ](../typescript/storage.md#sqlite-での実装例) では、データベースを開き直し、2往復分のメッセージを読み込みました。

ここでは、[SQLite アダプター](../../examples/storage/sqlite.ts) がインターフェース [`ThreadStorage`](../typescript/storage.md#インターフェース-threadstorage-を実装する) のメソッド `save()` と `load()` をどう実装しているか、同じ例で見ていきます。

## テーブルを設計する

以下の2テーブルは設計例です。同じフィールドを既存テーブルに対応付けることもできます。

スレッドの主キーは SDK が生成するグローバルに一意の `thread_id` です。所有者の `user_id` はスレッド行だけに保存します。各メッセージは `thread_id` でスレッドを参照するため、別々の会話で `message_id` をどちらも1から始められます。

利用者が複数の予約を持つこともあります。承認と復元も含め、毎回スレッドが対象の予約に属するか確認します。利用者 ID がテナント内でのみ一意ならスレッドに `tenant_id` も保存し、読み込みと更新のたびに両 ID を確認します。

| テーブル例 | アプリが保存する内容 |
| --- | --- |
| `agent_inside_threads` | 主キーは `thread_id`。各行に `user_id`、`state`、`version` と任意の圧縮用の要約を保存。 |
| `agent_inside_messages` | 主キーは `(thread_id, message_id)`。各行に役割、本文、会話に加わった版と外れた版を保存。 |

利用するデータベースの例と[セットアップ手順](../../examples/storage/README.md#your-own-repository)を参照してください。

| データベース | リポジトリの実装例 | スキーマの例 |
| --- | --- | --- |
| PostgreSQL | [pg](../../examples/typescript/serverless-nestjs/src/assistant/postgres.ts) | [threads.sql](../../examples/typescript/serverless-nestjs/threads.sql) |
| MySQL | [mysql2](../../examples/storage/mysql.ts) | [mysql.sql](../../examples/storage/mysql.sql) |
| SQLite | [node:sqlite](../../examples/storage/sqlite.ts) | サンプル内で作成 |

## スレッドと新しいメッセージを保存する

初回の回答後、SDK は版0と2件の新しいメッセージでメソッド `save()` を呼びます。SQLite アダプターは次の行を1つのトランザクションでコミットします。

| テーブル | 初回の回答後の行 |
| --- | --- |
| `agent_inside_threads` | この利用者とスレッドに対応する1行。SDK の `state` はそのまま、版は1、`compression` は null。 |
| `agent_inside_messages` | `added_version = 1`、`removed_version = NULL` の2行。メッセージ1は利用者の質問、2はアシスタントの回答。 |

版が0ならトランザクションを開始してスレッドを作成します。同じ ID がすでに存在する場合は何も書き込まず、メソッド `save()` は `false` を返します。

```sql
INSERT INTO agent_inside_threads (user_id, thread_id, state, version, compression)
VALUES (?, ?, ?, 1, ?)
ON CONFLICT(thread_id) DO NOTHING;
```

同じトランザクション内で引数 `added` の各メッセージにつき次の文を1回実行します。スレッド ID、メッセージ ID、役割、原文、新しい版（初回は1）をバインドします。

```sql
INSERT INTO agent_inside_messages
  (thread_id, message_id, role, content, added_version, removed_version)
VALUES (?, ?, ?, ?, ?, NULL);
```

すべての挿入に成功してからコミットします。以降も保存ごとに1つのトランザクションを使います。

1. 利用者、スレッド、[受け取った版](../reference/typescript-storage.md#load-と-save)を照合します。新しい状態と要約を保存し、版を1つ進めます。要約がなければ古い要約を消去します。
2. 前回は有効で `thread.messages` から外れた各メッセージの `removed_version` に新しい版を設定します。原文は残します。
3. 引数 `added` だけを挿入し、`added_version` に新しい版を設定します。全変更をまとめてコミットするかトランザクションをロールバックします。

SQLite の既存スレッドは読み込んだ版を条件に更新します。新しい状態、要約（または `NULL`）、認証済み利用者の ID、スレッド ID、受け取った版をバインドします。

```sql
UPDATE agent_inside_threads
SET state = ?, compression = ?, version = version + 1
WHERE user_id = ? AND thread_id = ? AND version = ?;
```

一致する行がなければ、何も更新せずに `false` を返します。一致したら有効な範囲から外れたメッセージに印を付けます。新しい版、更新したスレッド ID、残ったメッセージ ID の JSON 配列（例 `[3,4]`）をバインドします。

```sql
UPDATE agent_inside_messages
SET removed_version = ?
WHERE thread_id = ? AND removed_version IS NULL
  AND message_id NOT IN (SELECT value FROM json_each(?));
```

先ほどの `INSERT` で新しいメッセージを挿入してコミットします。引数 `added` が空でもスレッドの更新をコミットします。

例えば版3でメッセージ1と2を要約すると、両行が `removed_version = 3` になります。版2をすでに取得した読み手は引き続き両メッセージを読めます。版3を開いた読み手は要約と残りの原文を取得します。

## 有効なメッセージとスレッドの状態を読み込む

メソッド `agent.restore()` が会話を復元するとき、SQLite アダプターのメソッド `load()` は次の順で保存済みの行を読み込みます。

まず認証済みの利用者 ID と指定されたスレッド ID でスレッドを検索します。行がなければ `undefined` を返して終了します。あれば結果を `row` として保持します。

```sql
SELECT state, version, compression
FROM agent_inside_threads
WHERE user_id = ? AND thread_id = ?;
```

次に、読み込んだ版で有効だったメッセージを取得します。同じ利用者 ID とスレッド ID をバインドし、両方の版の照合に `row.version` を渡します。2つのクエリの間に別のリクエストが新しい版を保存しても、スレッドとメッセージの整合性を維持できます。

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

上記の空席照会は版1です。[予約変更](../typescript/storage.md#メッセージが増えない場合も保存する)もメッセージは2件ですが、4回保存するため版4になりレシートも残ります。メッセージ数から版を算出したり、確認文からレシートを復元したりしないでください。

圧縮に成功するとメソッド `load()` は要約対象の最後のメッセージより後の原文だけを返します。要約なしで古いメッセージが会話から外れることもあるため、サンプルでは保存した版を使って選びます。例えば圧縮に失敗して履歴が短くなったり、新しいリクエストが期限切れの変更案を置き換えたりする場合があります。

アプリは別途アーカイブ全体を検索できます。メソッド `agent.restore()` は保持中の会話と最新の結果を返します。両テーブルにアクセス制御と削除方針を適用します。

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
