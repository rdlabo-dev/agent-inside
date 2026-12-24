import aiomysql


class MySQLStorage:
    def __init__(self, pool: aiomysql.Pool, scope: str):
        self.pool = pool
        self.scope = scope

    async def load(self, key):
        async with self.pool.acquire() as db, db.cursor(aiomysql.DictCursor) as cursor:
            await cursor.execute("SELECT state, version FROM threads WHERE scope=%s AND id=%s", (self.scope, key))
            return await cursor.fetchone()

    async def save(self, key, state, version):
        async with self.pool.acquire() as db, db.cursor() as cursor:
            if not db.get_autocommit():
                raise RuntimeError("Thread saves require autocommit")
            if version == 0:
                try:
                    await cursor.execute(
                        "INSERT INTO threads (scope,id,state,version) VALUES (%s,%s,%s,1)", (self.scope, key, state)
                    )
                except aiomysql.IntegrityError as error:
                    if error.args[0] == 1062:
                        return False
                    raise
            else:
                await cursor.execute(
                    "UPDATE threads SET state=%s,version=version+1 WHERE scope=%s AND id=%s AND version=%s",
                    (state, self.scope, key, version),
                )
            return cursor.rowcount == 1
