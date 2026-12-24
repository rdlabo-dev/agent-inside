import json

import asyncpg
from messages import additions, metadata, restore


class PostgresStorage:
    def __init__(self, pool: asyncpg.Pool, owner: str):
        self.pool = pool
        self.owner = owner

    async def load(self, key):
        row = await self.pool.fetchrow(
            "SELECT body,version,active_ids,compression FROM inventory_threads WHERE owner=$1 AND id=$2",
            self.owner,
            key,
        )
        if row is None:
            return None
        messages = await self.pool.fetch(
            "SELECT message_id,role,content FROM inventory_messages WHERE owner=$1 AND id=$2 AND message_id=ANY($3::bigint[]) ORDER BY message_id",
            self.owner,
            key,
            json.loads(row[2]),
        )
        return restore(row, messages)

    async def save(self, key, thread, added):
        async with self.pool.acquire() as db, db.transaction():
            args = self.owner, key, *metadata(thread)
            if thread["version"] == 0:
                result = await db.execute(
                    "INSERT INTO inventory_threads (owner,id,body,active_ids,compression,version) VALUES ($1,$2,$3,$4,$5,1) ON CONFLICT DO NOTHING",
                    *args,
                )
                if result != "INSERT 0 1":
                    return False
            else:
                result = await db.execute(
                    "UPDATE inventory_threads SET body=$3,active_ids=$4,compression=$5,version=version+1 WHERE owner=$1 AND id=$2 AND version=$6",
                    *args,
                    thread["version"],
                )
                if result != "UPDATE 1":
                    return False
            await db.executemany(
                "INSERT INTO inventory_messages (owner,id,message_id,role,content) VALUES ($1,$2,$3,$4,$5)",
                additions(self.owner, key, added),
            )
            return True
