# スレッドとメッセージを SQL に保存する（Python）

## テーブルを設計する

以下の2テーブルは設計例です。同じフィールドを既存テーブルに対応付けることもできます。この例では予約と在庫の会話が両テーブルを共有します。

スレッドの主キーは SDK が生成するグローバルに一意の `thread_id` です。所有者の `user_id` はスレッド行だけに保存します。各メッセージは `thread_id` でスレッドを参照するため、別々の会話で `message_id` をどちらも1から始められます。

利用者が複数の予約を持つこともあります。承認と復元も含め、毎回スレッドが対象の予約に属するか確認します。利用者 ID がテナント内でのみ一意ならスレッドに `tenant_id` も保存し、読み込みと更新のたびに両 ID を確認します。

| テーブル例 | アプリが保存する内容 |
| --- | --- |
| `agent_inside_threads` | 主キーは `thread_id`。各行に `user_id`、`state`、`version` と任意の圧縮用の要約を保存。 |
| `agent_inside_messages` | 主キーは `(thread_id, message_id)`。各行に役割、本文、会話に加わったバージョンと外れたバージョンを保存。 |

利用するデータベースの例と[セットアップ手順](../../examples/storage/README.md#your-own-repository)を参照してください。

| データベース | リポジトリの実装例 | スキーマの例 |
| --- | --- | --- |
| PostgreSQL | [asyncpg](../../examples/storage/postgres_store.py) | [threads.sql](../../examples/typescript/serverless-nestjs/threads.sql) |
| MySQL | [aiomysql](../../examples/storage/mysql_store.py) | [mysql.sql](../../examples/storage/mysql.sql) |
| SQLite | [sqlite3](../../examples/storage/sqlite_store.py) | サンプル内で作成 |

[メッセージの変換処理](../../examples/storage/messages.py)が共通 SQL 形式を Python のフィールドに変換します。保存した要約の `messageId` も `message_id` になります。

## SQLite にスレッドを保存する

[SQLite アダプター](../../examples/storage/sqlite_store.py)は各スレッドを認証済みの利用者に関連付けます。[空席を照会するエージェント](../python/agent.md)を変数 `agent` に用意し、認証済みの利用者 U1 の会話を保存します。

```python
import sqlite3
from sqlite_store import SQLiteStorage

db = sqlite3.connect(":memory:", autocommit=True)
user_id = "U1"  # 認証済みの利用者 ID
storage = SQLiteStorage(db, user_id)
first = await agent.run("今夜、4人で座れるのは何時ですか？", storage=storage)
```

## スレッドと新しいメッセージを保存する

初回の回答後、SDK はバージョン0と2件の新しいメッセージで `save` を呼びます。SQLite アダプターは次の行を1つのトランザクションでコミットします。

| テーブル | 初回の回答後の行 |
| --- | --- |
| `agent_inside_threads` | この利用者とスレッドに対応する1行。SDK の `state` はそのまま、バージョンは1、`compression` は null。 |
| `agent_inside_messages` | `added_version = 1`、`removed_version = NULL` の2行。メッセージ1は利用者の質問、2はアシスタントの回答。 |

バージョンが0ならトランザクションを開始してスレッドを作成します。ID がすでに存在すればロールバックし、競合を報告します。

```sql
INSERT INTO agent_inside_threads (user_id, thread_id, state, version, compression)
VALUES (?, ?, ?, 1, ?)
ON CONFLICT(thread_id) DO NOTHING;
```

同じトランザクション内で `added` の各メッセージにつき次の文を1回実行します。スレッド ID、メッセージ ID、役割、原文、新しいバージョン（初回は1）をバインドします。

```sql
INSERT INTO agent_inside_messages
  (thread_id, message_id, role, content, added_version, removed_version)
VALUES (?, ?, ?, ?, ?, NULL);
```

すべての挿入に成功してからコミットします。以降も保存ごとに1つのトランザクションを使います。

1. 利用者、スレッド、[受け取ったバージョン](../reference/python-storage.md#load-と-save)を照合します。新しい状態と要約を保存し、バージョンを1つ進めます。要約がなければ古い要約を消去します。
2. 前回は有効で `thread["messages"]` から外れた各メッセージの `removed_version` に新しいバージョンを設定します。原文は残します。
3. `added` だけを挿入し、`added_version` に新しいバージョンを設定します。全変更をまとめてコミットするかトランザクションをロールバックします。

SQLite の既存スレッドは読み込んだバージョンを条件に更新します。新しい状態、要約（または `NULL`）、認証済み利用者の ID、スレッド ID、受け取ったバージョンをバインドします。

```sql
UPDATE agent_inside_threads
SET state = ?, compression = ?, version = version + 1
WHERE user_id = ? AND thread_id = ? AND version = ?;
```

一致する行がなければロールバックして `False` を返します。一致したら有効な範囲から外れたメッセージに印を付けます。新しいバージョン、更新したスレッド ID、残ったメッセージ ID の JSON 配列（例 `[3,4]`）をバインドします。

```sql
UPDATE agent_inside_messages
SET removed_version = ?
WHERE thread_id = ? AND removed_version IS NULL
  AND message_id NOT IN (SELECT value FROM json_each(?));
```

先ほどの `INSERT` で新しいメッセージを挿入してコミットします。`added` が空でもスレッドの更新をコミットします。

例えばバージョン3でメッセージ1と2を要約すると、両行が `removed_version = 3` になります。バージョン2をすでに取得した読み手は引き続き両メッセージを読めます。バージョン3を開いた読み手は要約と残りの原文を取得します。

## 有効なメッセージとスレッドの状態を読み込む

開いたままの同じデータベースに新しいアダプターを作ります。SDK はモデルを呼ばずに保存済みの行を読みます。このインメモリデータベースを閉じるとデータは消えます。

```python
if first.thread_id:
    reopened = SQLiteStorage(db, user_id)
    saved = await agent.restore(first.thread_id, storage=reopened)
    print(saved.history)
db.close()
```

履歴には質問と回答が順番に入ります。SQLite の例で `load` の実装を見てみましょう。

まず認証済みの利用者 ID と指定されたスレッド ID でスレッドを検索します。行がなければ `None` を返して終了します。あれば結果を `row` として保持します。

```sql
SELECT state, version, compression
FROM agent_inside_threads
WHERE user_id = ? AND thread_id = ?;
```

次に、読み込んだバージョンで有効だったメッセージを取得します。同じ利用者 ID とスレッド ID をバインドし、両方のバージョンの照合に `row` のバージョンを渡します。2つのクエリの間に別のリクエストが新しいバージョンを保存しても、スレッドとメッセージの整合性を維持できます。

```sql
SELECT message_id, role, content
FROM agent_inside_messages
JOIN agent_inside_threads USING (thread_id)
WHERE user_id = ? AND thread_id = ?
  AND added_version <= ?
  AND (removed_version IS NULL OR removed_version > ?)
ORDER BY message_id;
```

最後に `row` と2番目のクエリで取得した順序どおりのメッセージ（`rows`）を合わせてスレッドを復元します。次は [messages.py](../../examples/storage/messages.py) が正常な行のフィールドを変換する例です。アダプターは不正な要約を省略扱いにします。

```python
import json

state, version, notes = row
thread = {
    "state": state,
    "version": version,
    "messages": [
        {"message_id": i, "role": role, "content": content}
        for i, role, content in rows
    ],
}
if notes is not None:
    data = json.loads(notes)
    thread["compression"] = {
        "message_id": data["messageId"],
        "summary": data["summary"],
        "goals": data["goals"],
    }
```

上記の空席照会はバージョン1です。[予約変更](../python/storage.md#メッセージが増えない場合も保存する)もメッセージは2件ですが、4回保存するためバージョン4になりレシートも残ります。メッセージ数からバージョンを算出したり、確認文からレシートを復元したりしないでください。

圧縮に成功すると `load` は要約対象の最後のメッセージより後の原文だけを返します。要約なしで古いメッセージが会話から外れることもあるため、サンプルでは保存したバージョンを使って選びます。例えば圧縮に失敗して履歴が短くなったり、新しいリクエストが期限切れの変更案を置き換えたりする場合があります。

アプリは別途アーカイブ全体を検索できます。`agent.restore()` は保持中の会話と最新の結果を返します。両テーブルにアクセス制御と削除方針を適用します。

## アーカイブをページごとに読む

履歴画面では `load` とは別にアーカイブを検索します。毎回予約へのアクセス権を確認します。認証済みの利用者 ID、スレッド ID、現在のページの最小メッセージ ID をバインドします。最初のページではカーソル条件を省きます。

```sql
SELECT message_id, role, content
FROM agent_inside_messages
JOIN agent_inside_threads USING (thread_id)
WHERE user_id = ? AND thread_id = ? AND message_id < ?
ORDER BY message_id DESC
LIMIT 20;
```

各ページの順序を反転して表示します。アーカイブには現在のスレッドから外れたメッセージも含まれます。両テーブルに同じ保管・削除規則を適用します。

[ストレージ API](../reference/python-storage.md)
