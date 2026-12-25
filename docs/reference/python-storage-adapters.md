# ストレージアダプター（Python）

各関数はプロトコル [`ThreadStorage`](python-storage.md#threadstorage) を実装したオブジェクトを返します。メソッド `agent.run()` の引数 `storage` に指定すると、スレッドごとに最新のスナップショットを保存します。

| 保存先 | 呼び出し方 | インポート元 |
| --- | --- | --- |
| メモリ | [`memory_storage()`](#memory_storage) | `agent_inside` |
| Redis / Valkey | [`redis_storage(client, *, prefix="agent-inside")`](#redis_storage) | `agent_inside.redis` |

## `memory_storage()`

引数はありません。呼び出すたびに独立した保存先が作られます。同じイベントループ内で、同じ利用者の会話には同じインスタンスを使います。プロセスが終了するとデータは失われます。

```python
from agent_inside import memory_storage

storage = memory_storage()
```

## `redis_storage()`

| 引数 | 型 | 必須 | 既定値 |
| --- | --- | --- | --- |
| `client` | 非同期メソッド `eval(script, numkeys, *keys_and_args)` を持つクライアント | はい | — |
| `prefix` | `str`。キーワード引数で指定 | いいえ | `"agent-inside"` |

読み込みと保存の両方で Lua スクリプトを実行します。`redis.asyncio` のクライアントを、スクリプトを実行できる書き込み可能なプライマリに接続します。

```python
from agent_inside.redis import redis_storage

storage = redis_storage(client, prefix="user:U1")
```

利用者ごとに保存先を分ける場合は、アプリが認証済みの利用者情報から接頭辞を決めます。同じスレッドを読み込むときも同じ接頭辞を指定してください。

| 引数 `prefix` | 保存キー |
| --- | --- |
| 省略 | `agent-inside:<スレッド ID>` |
| `"user:U1"` | `user:U1:<スレッド ID>` |
| 空文字列 `""` | `<スレッド ID>` |

[Redis / Valkey の接続例](../../examples/storage/README.md#redis-and-valkey)では、クライアントの作成から保存先の設定までを確認できます。
