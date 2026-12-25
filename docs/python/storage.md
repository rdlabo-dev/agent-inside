# ストレージ（Python）

> **利用者**　今夜、4人で座れますか？
>
> **エージェント**　19時と20時に空席があります。
>
> **利用者**　6人なら？
>
> **エージェント**　20時に空席があります。

## 会話を管理する

### 追加の質問をする

アプリの[エージェント](agent.md#チャットを作る)から最初の応答を受け取ったら、スレッド ID を保存します。次の質問では同じストレージと一緒にその ID を渡します。

```python
from agent_inside import memory_storage

storage = memory_storage()
reply = await agent.run("今夜、4人で座れますか？", storage=storage)
if reply.thread_id:
    follow_up = await agent.run("6人なら？", storage=storage, thread_id=reply.thread_id)
    if follow_up.status == "completed":
        print(follow_up.output)
```

利用者は日付や空席を調べたいことを繰り返さずに、人数だけを変更できます。

### チャット画面を開き直す

モデルを呼び出さずにメッセージを表示するには、スレッドを復元します。

```python
if reply.thread_id:
    saved = await agent.restore(reply.thread_id, storage=storage)
    print(saved.history)
```

### アプリにある履歴から始める

SDK のスレッドを開始する前にアプリで4人の空席についてやり取りしていたら、初回の `prior` に過去の質問と回答の組を渡します。`thread_id` は省きます。

```python
seeded = await agent.run(
    "6人なら？",
    storage=storage,
    prior=[("今夜、4人で座れますか？", "19:00, 20:00")],
)
```

`prior` は今回のターンだけに使われます。渡した対話はスレッドにコピーせず、新しい質問と回答を保存します。続きは返された `thread_id` を渡し、`prior` を省きます。

### 長い会話

次の質問を処理する前に SDK が古い対話を要約する場合があります。`restore()` は保持している原文を返します。全文が必要なら保存時に新しいメッセージをアーカイブします。[圧縮の仕組み](../reference/context.md#長い会話)

## ストレージが必要な場合

- 照会専用のエージェントに1回だけ質問する場合はストレージを省けます。
- アクションを登録したエージェントには、空席照会だけでも毎回ストレージが必要です。

### 利用者を分けてアクセス権を確認する

復元を含むリクエストごとに、アプリで利用者を認証し、予約へのアクセス権を確認してストレージの範囲を選びます。`context` が必要なら毎回最新の認証済みコンテキストを渡します。スレッド ID は会話の特定に使います。ID 自体にアクセス権はありません。範囲ごとに保存先やキーの接頭辞を分けるか、すべての SQL クエリで範囲を指定します。

例えばテナント、利用者、機能、リソースの組み合わせごとに固定の範囲を割り当てます。同じ利用者でも予約42と在庫商品42は別の範囲です。予約42についての2つの会話は別々のスレッド ID を持つため、同じ範囲を使えます。

## 保存形式を選ぶ

後で何を取得したいかで選びます。どちらも SQL とキーバリューストアで使えます。

| 形式 | 保存する内容 | 適した用途 |
| --- | --- | --- |
| [スナップショット](#スナップショットで保存する) | 現在のスレッド全体を1つの値として保存 | 会話の再開や承認待ちの変更の処理 |
| [正規化](#正規化して保存する) | スレッドの状態と各メッセージを別々のレコードに保存 | 原文の検索や圧縮後も含めた会話全文の保持 |

## スナップショットで保存する

保存に成功するたびに前のスナップショットを置き換えます。会話が長くなると古いメッセージが含まれなくなることがあります。

### 共有と永続化

単一プロセスで1人の利用者を扱うには `memory_storage()` を使います。デプロイ時は次のリクエストがどこで処理されるかを考えます。

- 別のワーカーから最初のワーカーのメモリは見えません。複数のインスタンスにリクエストが届く場合は共有ストレージを使います。
- 再起動するとメモリ上の会話や承認待ちの変更案は消えます。再起動後も必要なら永続ストレージを使います。

両方が必要なら永続化を設定した共有ストレージを選びます。

### 組み込みアダプター

`memory_storage()` を以下のいずれかに置き換えます。ツール、エージェント、MCP サーバーの呼び出し方は変わりません。

| スレッドの保存先 | アダプター |
| --- | --- |
| 単一プロセス内（テストやローカルの例） | `memory_storage()` |
| Redis または Valkey | [`redis_storage(client, prefix=prefix)`](../../examples/storage/README.md#redis-and-valkey)（`agent_inside.redis`）。`redis.asyncio` クライアントを使用 |

### ワーカー間でスレッドを共有する

接続済みの Redis `client` と、サーバーが認証済みの利用者と予約に割り当てた固定の `scope` を使います。新しい会話を始める前にメモリ上のストレージを置き換えます。

```python
from agent_inside.redis import redis_storage

storage = redis_storage(client, prefix="booking:" + scope)
```

あるワーカーで会話を始め、別のワーカーで同じ接頭辞を使って復元します。別の範囲からアクセスできないことも確認します。既存のメモリ上のスレッドは元のプロセスに残ります。

永続アダプターの既定のキーは `agent-inside:<threadId>` です。`prefix` を指定すると `agent-inside` が置き換わります。空なら ID をそのまま使います。

独自のスナップショット保存先も同じ[読み書きの仕様](#load-と-save)に従います。版を1つ進め、`Thread` 全体を保存します。

## 正規化して保存する

アプリのデータモデルとアクセス規則に合わせてテーブルを設計します。SDK によるスキーマの指定はありません。会話をすでに会員や予約と関連付けていれば、その関係を維持して既存のテーブルを再利用します。

アプリの `ThreadStorage` 実装が保存時に SDK の `Thread` を各レコードに変換し、読み込み時に復元します。接続、トランザクション、保管期間はアプリが管理します。SDK はメッセージ ID の割り当て、有効なメッセージの選択、[圧縮用の要約](../reference/context.md#長い会話)の作成を行います。

### アプリに ThreadStorage を実装する

[SDK の型定義](../../sdk/python/agent_inside/_types.py)には非同期メソッドが2つあります。ストレージごとにリクエストの[認可範囲](#利用者を分けてアクセス権を確認する)を設定します。SDK は両メソッドにスレッド ID をそのまま渡します。

### `load` と `save`

```python
from agent_inside import ThreadStorage, Thread, Message
```

| 非同期メソッド | await 時の戻り値 |
| --- | --- |
| `load(thread_id: str, /)` | `Thread \| None` |
| `save(thread_id: str, thread: Thread, added: list[Message], /)` | `bool` |

- `load` は確定済みの[スレッド](#スレッドのフィールド)を1件返します。存在しなければ `None` を返します。
- `save` は版の確認とスレッドの書き込みをアトミックに行います。版が0なら未作成の場合だけ作成し、それ以外は保存済みの版との一致を求めます。`version + 1` を保存し、コミット後に `True` を返します。
- 版が競合したら書き込まずに `False` を返します。ストレージ障害は例外にします。

### 既存の会話と関連付ける

初回は `thread_id` を省きます。SDK は新しい UUID で `load` を呼びます。存在しなければ `None` を返します。最初の保存成功時に UUID をアプリの会話に関連付け、以降は保存した UUID を渡します。未知の ID を渡すと存在しないスレッドを再開しようとして競合します。

### スレッドのフィールド

| フィールド | 保存する内容 |
| --- | --- |
| `state` | 内部の実行状態。文字列をそのまま保存します。 |
| `messages` | 現在有効なメッセージの原文を順番に保持します。各要素は数値の `message_id`、`user` または `assistant` の `role`、テキストの `content` を持ちます。ID はスレッド内で増加し、欠番もあります。 |
| `compression` | 任意の要約情報。対象の最後の回答の `message_id`、要約 `summary`、目標リスト `goals` を含みます。各目標は文字列 `goal` と制約リスト `constraints` を持ちます。省略時は古い要約を消去します。 |
| `version` | 確定した保存の回数。保存時には書き込み前の期待バージョンを示し、初期値は0です。 |

スレッドの `version` は保存回数です。ツールの契約を識別するエージェントの `version` とは独立しています。

### 保存ごとに変わる内容

`thread` は前回確定した版を持つ次のスナップショット全体です。`added` は新しいメッセージだけを順番に含みます。スナップショット方式では `added` を無視できます。正規化する場合は新しいメッセージだけを挿入し、`added` が空でもスレッドを更新します。

利用者が「予約を4人に変更してください」と新しい会話を始めます。最初の承認前に料金が200ドルから220ドルに上がり、利用者は新しい変更案を承認します。SDK は `save` を4回呼びます。

| 保存のタイミング | 受け取った版 | `thread["messages"]` の ID | `added` の ID | 確定した版 |
| --- | ---: | --- | --- | ---: |
| 200ドルの変更案を表示 | 0 | [1] | [1] | 1 |
| 改定後の220ドルの変更案を表示 | 1 | [1] | [] | 2 |
| 承認後に処理権を確保 | 2 | [1] | [] | 3 |
| レシートを記録 | 3 | [1, 2] | [2] | 4 |

表では ID だけを示しましたが、両配列には完全なメッセージオブジェクトが入ります。最後の保存で `added` に入るのは確認文だけです。

```json
[{"message_id": 2, "role": "assistant", "content": "予約を4人に変更しました。合計は220ドルです。"}]
```

変更案を改定すると `added` が空でも実行状態が更新されます。単独のツール呼び出しにはチャットメッセージがありません。

### 同時保存

複数のターンが並行して回答の生成やプレビューの計算を行えます。承認済みの変更を実行する前に SDK がどの呼び出し元が実行を担当するかを記録します。この記録をコミットした呼び出し元だけがツールを実行できます。実行全体を1つのトランザクションで囲むと、予約の変更後に処理権の確保がロールバックされるおそれがあります。

`thread_conflict` で停止した場合は、次の操作を決める前にスレッドを復元します。結果が不明なら再試行前に[業務サービスのレシートを確認](../reference/errors.md#実行結果が不明な場合)します。

## SQL の実装例

### テーブルを設計する

以下の2テーブルは設計例です。同じフィールドを既存テーブルに対応付けることもできます。この例では予約と在庫の会話が両テーブルを共有します。

スレッドの主キーは SDK が生成するグローバルに一意の `thread_id` です。所有者の `user_id` はスレッド行だけに保存します。各メッセージは `thread_id` でスレッドを参照するため、別々の会話で `message_id` をどちらも1から始められます。

利用者が複数の予約を持つこともあります。承認と復元も含め、毎回スレッドが対象の予約に属するか確認します。利用者 ID がテナント内でのみ一意ならスレッドに `tenant_id` も保存し、読み込みと更新のたびに両 ID を確認します。

| テーブル例 | アプリが保存する内容 |
| --- | --- |
| `agent_inside_threads` | 主キーは `thread_id`。各行に `user_id`、`state`、`version` と任意の圧縮用の要約を保存。 |
| `agent_inside_messages` | 主キーは `(thread_id, message_id)`。各行に役割、本文、会話に加わった版と外れた版を保存。 |

利用するデータベースの例と[セットアップ手順](../../examples/storage/README.md#your-own-repository)を参照してください。

| データベース | リポジトリの実装例 | スキーマの例 |
| --- | --- | --- |
| PostgreSQL | [asyncpg](../../examples/storage/postgres_store.py) | [threads.sql](../../examples/typescript/serverless-nestjs/threads.sql) |
| MySQL | [aiomysql](../../examples/storage/mysql_store.py) | [mysql.sql](../../examples/storage/mysql.sql) |
| SQLite | [sqlite3](../../examples/storage/sqlite_store.py) | サンプル内で作成 |

[メッセージの変換処理](../../examples/storage/messages.py)が共通 SQL 形式を Python のフィールドに変換します。保存した要約の `messageId` も `message_id` になります。

### SQLite にスレッドを保存する

[SQLite アダプター](../../examples/storage/sqlite_store.py)は各スレッドを認証済みの利用者に関連付けます。ここでは `agent` は空席照会用のエージェント、`guest` はアプリの認証処理から受け取った利用者です。最初の質問にはモデルの利用料がかかる場合があります。

```python
import sqlite3
from sqlite_store import SQLiteStorage

db = sqlite3.connect(":memory:", autocommit=True)
user_id = guest.id
storage = SQLiteStorage(db, user_id)
first = await agent.run("今夜、4人で座れるのは何時ですか？", storage=storage)
```

### スレッドと新しいメッセージを保存する

初回の回答後、SDK は版0と2件の新しいメッセージで `save` を呼びます。SQLite アダプターは次の行を1つのトランザクションでコミットします。

| テーブル | 初回の回答後の行 |
| --- | --- |
| `agent_inside_threads` | この利用者とスレッドに対応する1行。SDK の `state` はそのまま、版は1、`compression` は null。 |
| `agent_inside_messages` | `added_version = 1`、`removed_version = NULL` の2行。メッセージ1は利用者の質問、2はアシスタントの回答。 |

版が0ならトランザクションを開始してスレッドを作成します。ID がすでに存在すればロールバックし、競合を報告します。

```sql
INSERT INTO agent_inside_threads (user_id, thread_id, state, version, compression)
VALUES (?, ?, ?, 1, ?)
ON CONFLICT(thread_id) DO NOTHING;
```

同じトランザクション内で `added` の各メッセージにつき次の文を1回実行します。スレッド ID、メッセージ ID、役割、原文、新しい版（初回は1）をバインドします。

```sql
INSERT INTO agent_inside_messages
  (thread_id, message_id, role, content, added_version, removed_version)
VALUES (?, ?, ?, ?, ?, NULL);
```

すべての挿入に成功してからコミットします。以降も保存ごとに1つのトランザクションを使います。

1. 利用者、スレッド、[受け取った版](#load-と-save)を照合します。新しい状態と要約を保存し、版を1つ進めます。要約がなければ古い要約を消去します。
2. 前回は有効で `thread["messages"]` から外れた各メッセージの `removed_version` に新しい版を設定します。原文は残します。
3. `added` だけを挿入し、`added_version` に新しい版を設定します。全変更をまとめてコミットするかトランザクションをロールバックします。

SQLite の既存スレッドは読み込んだ版を条件に更新します。新しい状態、要約（または `NULL`）、認証済み利用者の ID、スレッド ID、受け取った版をバインドします。

```sql
UPDATE agent_inside_threads
SET state = ?, compression = ?, version = version + 1
WHERE user_id = ? AND thread_id = ? AND version = ?;
```

一致する行がなければロールバックして `False` を返します。一致したら有効な範囲から外れたメッセージに印を付けます。新しい版、更新したスレッド ID、残ったメッセージ ID の JSON 配列（例 `[3,4]`）をバインドします。

```sql
UPDATE agent_inside_messages
SET removed_version = ?
WHERE thread_id = ? AND removed_version IS NULL
  AND message_id NOT IN (SELECT value FROM json_each(?));
```

先ほどの `INSERT` で新しいメッセージを挿入してコミットします。`added` が空でもスレッドの更新をコミットします。

例えば版3でメッセージ1と2を要約すると、両行が `removed_version = 3` になります。版2をすでに取得した読み手は引き続き両メッセージを読めます。版3を開いた読み手は要約と残りの原文を取得します。

### 有効なメッセージとスレッドの状態を読み込む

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

次に、読み込んだ版で有効だったメッセージを取得します。同じ利用者 ID とスレッド ID をバインドし、両方の版の照合に `row` の版を渡します。2つのクエリの間に別のリクエストが新しい版を保存しても、スレッドとメッセージの整合性を維持できます。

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

上記の空席照会は版1です。[予約変更](#保存ごとに変わる内容)もメッセージは2件ですが、4回保存するため版4になりレシートも残ります。メッセージ数から版を算出したり、確認文からレシートを復元したりしないでください。

圧縮に成功すると `load` は要約対象の最後のメッセージより後の原文だけを返します。要約なしで古いメッセージが会話から外れることもあるため、サンプルでは保存した版を使って選びます。例えば圧縮に失敗して履歴が短くなったり、新しいリクエストが期限切れの変更案を置き換えたりする場合があります。

アプリは別途アーカイブ全体を検索できます。`agent.restore()` は保持中の会話と最新の結果を返します。両テーブルにアクセス制御と削除方針を適用します。

### アーカイブをページごとに読む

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
