import aiomysql
from messages import additions, metadata, restore


class MySQLStorage:
    def __init__(self, pool: aiomysql.Pool, scope: str):
        self.pool = pool
        self.scope = scope

    async def load(self, key):
        async with self.pool.acquire() as db, db.cursor() as cursor:
            await cursor.execute(
                "SELECT state,version,active_ids,compression FROM agent_inside_threads WHERE scope=%s AND id=%s",
                (self.scope, key),
            )
            row = await cursor.fetchone()
            if row is None:
                return None
            await cursor.execute(
                "SELECT message_id,role,content FROM agent_inside_messages WHERE scope=%s AND id=%s AND message_id IN (SELECT mid FROM JSON_TABLE(%s, '$[*]' COLUMNS(mid BIGINT PATH '$')) AS ids) ORDER BY message_id",
                (self.scope, key, row[2]),
            )
            return restore(row, await cursor.fetchall())

    async def save(self, key, thread, added):
        async with self.pool.acquire() as db, db.cursor() as cursor:
            if not db.get_autocommit():
                raise RuntimeError("Thread saves require autocommit")
            version = thread["version"]
            values = metadata(thread)
            await db.begin()
            try:
                if version == 0:
                    try:
                        await cursor.execute(
                            "INSERT INTO agent_inside_threads (scope,id,state,active_ids,compression,version) VALUES (%s,%s,%s,%s,%s,1)",
                            (self.scope, key, *values),
                        )
                    except aiomysql.IntegrityError as error:
                        if error.args[0] != 1062:
                            raise
                        await db.rollback()
                        return False
                else:
                    await cursor.execute(
                        "UPDATE agent_inside_threads SET state=%s,active_ids=%s,compression=%s,version=version+1 WHERE scope=%s AND id=%s AND version=%s",
                        (*values, self.scope, key, version),
                    )
                    if cursor.rowcount != 1:
                        await db.rollback()
                        return False
                if rows := additions(self.scope, key, added):
                    await cursor.executemany(
                        "INSERT INTO agent_inside_messages (scope,id,message_id,role,content) VALUES (%s,%s,%s,%s,%s)",
                        rows,
                    )
                await db.commit()
                return True
            except BaseException:
                await db.rollback()
                raise
