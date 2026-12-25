```python id=storage-memory
from agent_inside import memory_storage

storage = memory_storage()
```

```diff id=storage-redis
- from agent_inside import memory_storage
+ from agent_inside.redis import redis_storage

- storage = memory_storage()
+ user_id = "U1"  # 認証済みの利用者 ID
+ storage = redis_storage(client, prefix=f"user:{user_id}")
```

```diff id=storage-sqlite
- from agent_inside import memory_storage
+ import sqlite3
+ from sqlite_store import SQLiteStorage

- storage = memory_storage()
+ db = sqlite3.connect("chat.sqlite", autocommit=True)
+ user_id = "U1"  # 認証済みの利用者 ID
+ storage = SQLiteStorage(db, user_id)
```
