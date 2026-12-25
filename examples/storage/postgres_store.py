import asyncpg
from messages import additions, metadata, restore


class PostgresStorage:
    def __init__(self, pool: asyncpg.Pool, user_id: str):
        self.pool = pool
        self.user_id = user_id

    async def load(self, key):
        row = await self.pool.fetchrow(
            "SELECT state,version,compression #>> '{}' AS compression FROM agent_inside_threads WHERE user_id=$1 AND thread_id=$2",
            self.user_id,
            key,
        )
        if row is None:
            return None
        messages = await self.pool.fetch(
            "SELECT message_id,role,content FROM agent_inside_messages JOIN agent_inside_threads USING(thread_id) WHERE user_id=$1 AND thread_id=$2 AND added_version<=$3 AND (removed_version IS NULL OR removed_version>$3) ORDER BY message_id",
            self.user_id,
            key,
            row[1],
        )
        return restore(row, messages)

    async def save(self, key, thread, added):
        async with self.pool.acquire() as db, db.transaction():
            args = self.user_id, key, *metadata(thread, json_column=True)
            if thread["version"] == 0:
                result = await db.execute(
                    "INSERT INTO agent_inside_threads (user_id,thread_id,state,compression,version) VALUES ($1,$2,$3,$4,1) ON CONFLICT DO NOTHING",
                    *args,
                )
                if result != "INSERT 0 1":
                    return False
            else:
                result = await db.execute(
                    "UPDATE agent_inside_threads SET state=$3,compression=$4,version=version+1 WHERE user_id=$1 AND thread_id=$2 AND version=$5",
                    *args,
                    thread["version"],
                )
                if result != "UPDATE 1":
                    return False
            await db.execute(
                "UPDATE agent_inside_messages SET removed_version=$2 WHERE thread_id=$1 AND removed_version IS NULL AND NOT (message_id=ANY($3::bigint[]))",
                key,
                thread["version"] + 1,
                [m["message_id"] for m in thread["messages"]],
            )
            await db.executemany(
                "INSERT INTO agent_inside_messages (thread_id,message_id,role,content,added_version) VALUES ($1,$2,$3,$4,$5)",
                additions(key, thread["version"] + 1, added),
            )
            return True
