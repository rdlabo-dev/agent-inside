import json

import aiomysql
from messages import additions, metadata, restore


class MySQLStorage:
    def __init__(self, pool: aiomysql.Pool, user_id: str):
        self.pool = pool
        self.user_id = user_id

    async def load(self, key):
        async with self.pool.acquire() as db, db.cursor() as cursor:
            await cursor.execute(
                "SELECT state,version,JSON_UNQUOTE(JSON_EXTRACT(compression, '$')) AS compression FROM agent_inside_threads WHERE user_id=%s AND thread_id=%s",
                (self.user_id, key),
            )
            row = await cursor.fetchone()
            if row is None:
                return None
            await cursor.execute(
                "SELECT message_id,role,content FROM agent_inside_messages JOIN agent_inside_threads USING(thread_id) WHERE user_id=%s AND thread_id=%s AND added_version<=%s AND (removed_version IS NULL OR removed_version>%s) ORDER BY message_id",
                (self.user_id, key, row[1], row[1]),
            )
            return restore(row, await cursor.fetchall())

    async def save(self, key, thread, added):
        async with self.pool.acquire() as db, db.cursor() as cursor:
            if not db.get_autocommit():
                raise RuntimeError("Thread saves require autocommit")
            version = thread["version"]
            values = metadata(thread, json_column=True)
            await db.begin()
            try:
                if version == 0:
                    try:
                        await cursor.execute(
                            "INSERT INTO agent_inside_threads (user_id,thread_id,state,compression,version) VALUES (%s,%s,%s,%s,1)",
                            (self.user_id, key, *values),
                        )
                    except aiomysql.IntegrityError as error:
                        if error.args[0] != 1062:
                            raise
                        await db.rollback()
                        return False
                else:
                    await cursor.execute(
                        "UPDATE agent_inside_threads SET state=%s,compression=%s,version=version+1 WHERE user_id=%s AND thread_id=%s AND version=%s",
                        (*values, self.user_id, key, version),
                    )
                    if cursor.rowcount != 1:
                        await db.rollback()
                        return False
                await cursor.execute(
                    "UPDATE agent_inside_messages SET removed_version=%s WHERE thread_id=%s AND removed_version IS NULL AND message_id NOT IN (SELECT mid FROM JSON_TABLE(%s, '$[*]' COLUMNS(mid BIGINT PATH '$')) AS ids)",
                    (version + 1, key, json.dumps([m["message_id"] for m in thread["messages"]])),
                )
                if rows := additions(key, thread["version"] + 1, added):
                    await cursor.executemany(
                        "INSERT INTO agent_inside_messages (thread_id,message_id,role,content,added_version) VALUES (%s,%s,%s,%s,%s)",
                        rows,
                    )
                await db.commit()
                return True
            except BaseException:
                await db.rollback()
                raise
