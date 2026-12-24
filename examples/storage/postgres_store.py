import asyncpg


class PostgresStorage:
    def __init__(self, pool: asyncpg.Pool, owner: str):
        self.pool = pool
        self.owner = owner

    async def load(self, key):
        row = await self.pool.fetchrow(
            "SELECT body AS state,version FROM inventory_threads WHERE owner=$1 AND id=$2", self.owner, key
        )
        return dict(row) if row else None

    async def save(self, key, state, version):
        if version == 0:
            result = await self.pool.execute(
                "INSERT INTO inventory_threads (owner,id,body,version) VALUES ($1,$2,$3,1) ON CONFLICT DO NOTHING",
                self.owner,
                key,
                state,
            )
            return result == "INSERT 0 1"
        result = await self.pool.execute(
            "UPDATE inventory_threads SET body=$3,version=version+1 WHERE owner=$1 AND id=$2 AND version=$4",
            self.owner,
            key,
            state,
            version,
        )
        return result == "UPDATE 1"
