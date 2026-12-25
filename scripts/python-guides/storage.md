```python id=storage-memory
from agent_inside import memory_storage

storage = memory_storage()
```

<!-- text=storage-conversation -->
「今夜、4人で座れますか？」に続けて、同じ会話（スレッド）で「6人なら？」と質問します。[クイックスタート](../../docs/python/README.md#2-チャットでツールを使う)の関数 `main()` で、`reply = await agent.run(...)` から `print(reply.output)` までを次のコードに置き換えてください。`async with` の中で変数 `agent` を定義した行と同じ深さにインデントします。

<!-- text=storage-redis -->
Redis と Valkey のどちらでも、関数 [`redis_storage()`](../../examples/storage/README.md#redis-and-valkey) を使います。変数 `client` には接続済みの非同期クライアント（`redis.asyncio`）を用意し、引数 `prefix` には認証済みの利用者 ID を含めます。

```diff id=storage-redis
- from agent_inside import memory_storage
+ from agent_inside.redis import redis_storage

- storage = memory_storage()
+ user_id = "U1"  # 認証済みの利用者 ID
+ storage = redis_storage(client, prefix=f"user:{user_id}")
```

<!-- text=storage-save -->
| 引数 | 内容 |
| --- | --- |
| `thread_id` | スレッド ID の `T1` |
| `thread` | 更新後の実行状態とメッセージ4件を含むスレッド。キー `version` の値は保存前の1 |
| `added` | メッセージ ID が3と4の「6人なら？」とその回答 |

<!-- text=storage-sqlite -->
[ファイル `sqlite_store.py`](../../examples/storage/sqlite_store.py) と [`messages.py`](../../examples/storage/messages.py) をアプリのコードと同じディレクトリに置き、次のように読み込みます。

```diff id=storage-sqlite
- from agent_inside import memory_storage
+ import sqlite3
+ from sqlite_store import SQLiteStorage

- storage = memory_storage()
+ db = sqlite3.connect("chat.sqlite", autocommit=True)
+ user_id = "U1"  # 認証済みの利用者 ID
+ storage = SQLiteStorage(db, user_id)
```

<!-- text=storage-sqlite-owner -->
クラス `SQLiteStorage` で作成した保存先では、利用者 ID とスレッド ID の両方が一致する行だけを読み書きします。
