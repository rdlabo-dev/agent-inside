import json

import asyncpg
from messages import additions, metadata, restore


class PostgresStorage:
    def __init__(self, pool: asyncpg.Pool, scope: str):
        self.pool = pool
        self.scope = scope

    async def load(self, key):
        row = await self.pool.fetchrow(
            "SELECT state,version,active_ids,compression FROM agent_inside_threads WHERE scope=$1 AND id=$2",
            self.scope,
            key,
        )
        if row is None:
            return None
        messages = await self.pool.fetch(
            "SELECT message_id,role,content FROM agent_inside_messages WHERE scope=$1 AND id=$2 AND message_id=ANY($3::bigint[]) ORDER BY message_id",
            self.scope,
            key,
            json.loads(row[2]),
        )
        return restore(row, messages)

    async def save(self, key, thread, added):
        async with self.pool.acquire() as db, db.transaction():
            args = self.scope, key, *metadata(thread)
            if thread["version"] == 0:
                result = await db.execute(
                    "INSERT INTO agent_inside_threads (scope,id,state,active_ids,compression,version) VALUES ($1,$2,$3,$4,$5,1) ON CONFLICT DO NOTHING",
                    *args,
                )
                if result != "INSERT 0 1":
                    return False
            else:
                result = await db.execute(
                    "UPDATE agent_inside_threads SET state=$3,active_ids=$4,compression=$5,version=version+1 WHERE scope=$1 AND id=$2 AND version=$6",
                    *args,
                    thread["version"],
                )
                if result != "UPDATE 1":
                    return False
            await db.executemany(
                "INSERT INTO agent_inside_messages (scope,id,message_id,role,content) VALUES ($1,$2,$3,$4,$5)",
                additions(self.scope, key, added),
            )
            return True
