"""Pause a Python approval after reading the offer and submit the same decision from Node."""

import asyncio
import os
import sqlite3
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest import TestCase
from uuid import uuid4

from agent_inside.sqlite import sqlite_storage
from booking import update


async def exercise(storage, scope, file):
    writes = []

    def change(guests, revision, key):
        writes.append(key)
        return {"status": "completed", "text": "Updated"}

    context = SimpleNamespace(can_change=True, current=lambda: (1, 2), change=change)
    options = dict(context=context, storage=storage)
    offer = await update(4, **options)

    async def submit():
        child = await asyncio.create_subprocess_exec(
            "node",
            str(Path(__file__).with_name("approve.mjs")),
            file,
            scope,
            offer.action_id,
            stdout=asyncio.subprocess.PIPE,
        )
        try:
            output, _ = await asyncio.wait_for(child.communicate(), 15)
        finally:
            if child.returncode is None:
                child.kill()
                await child.wait()
        assert child.returncode == 0
        return output.strip()

    load = storage.load
    contender = []

    async def race(key):
        row = await load(key)
        contender.append(await submit())
        return row

    storage.load = race
    result = await update(action_id=offer.action_id, action="approve", **options)
    storage.load = load
    assert result.status == "executed"
    assert writes == [offer.action_id]
    assert contender == [b"busy"]
    assert await submit() == b""  # A later retry sees the receipt.
    assert (await update.restore(offer.thread_id, **options)).status == "executed"


async def check_lost_lease(client, storage):
    from redis.exceptions import ResponseError

    key = storage.prefix + ":stale"
    lock = "lock:" + key
    with TestCase().assertRaisesRegex(ResponseError, "Thread lock lost"):
        async with storage.with_lock(key):
            await storage.save(key, "original")
            # A new worker acquired the lock while this worker was paused.
            await client.set(lock, "successor", ex=30)
            with TestCase().assertRaises(ResponseError) as save:
                await storage.save(key, "stale")
    # A failed release can mask a failed assertion inside the lock.
    assert "Thread lock lost" in str(save.exception)
    assert await client.get(key) == b"original"
    assert await client.get(lock) == b"successor"


async def check_sql_lease(db, storage):
    key = storage.prefix + ":stale"
    with TestCase().assertRaisesRegex(RuntimeError, "Thread lock lost"):
        async with storage.with_lock(key):
            await storage.save(key, "original")
            db.execute("UPDATE agent_inside_threads SET expires = 0 WHERE id = ?", (key,))
            with TestCase().assertRaisesRegex(RuntimeError, "Thread lock lost") as expired:
                await storage.load(key)
            db.execute(
                "UPDATE agent_inside_threads SET owner = 'successor', expires = unixepoch()+30 WHERE id = ?", (key,)
            )
            with TestCase().assertRaisesRegex(RuntimeError, "Thread lock lost") as stale:
                await storage.save(key, "stale")
    assert expired.exception and stale.exception
    assert db.execute("SELECT body,owner FROM agent_inside_threads WHERE id = ?", (key,)).fetchone() == (
        "original",
        "successor",
    )


async def main():
    scope = str(uuid4())
    prefix = "agent-inside:" + scope

    def schema(name):
        return (Path(__file__).parents[1] / (name + ".sql")).read_text()

    if url := os.getenv("TEST_MYSQL_URL"):
        from urllib.parse import urlparse

        import aiomysql
        from agent_inside.mysql import mysql_storage

        config = urlparse(url)
        async with aiomysql.create_pool(
            host=config.hostname,
            port=config.port or 3306,
            user=config.username,
            password=config.password,
            db=config.path[1:],
            autocommit=True,
            charset="utf8mb4",
        ) as pool:
            async with pool.acquire() as db, db.cursor() as cursor:
                await cursor.execute(schema("mysql"))
            await exercise(mysql_storage(pool, prefix=prefix), scope, "-")
    elif url := os.getenv("TEST_POSTGRES_URL"):
        import asyncpg
        from agent_inside.postgres import postgres_storage

        async with asyncpg.create_pool(url) as pool:
            await pool.execute(schema("postgres"))
            await exercise(postgres_storage(pool, prefix=prefix), scope, "-")
    elif url := os.getenv("TEST_REDIS_URL"):
        from agent_inside.redis import redis_storage
        from redis.asyncio import Redis

        async with Redis.from_url(url) as client:
            storage = redis_storage(client, prefix=prefix)
            await exercise(storage, scope, "-")
            await check_lost_lease(client, storage)
    else:
        with TemporaryDirectory() as directory:
            file = str(Path(directory) / "threads.db")
            db = sqlite3.connect(file, autocommit=True)
            try:
                db.execute(schema("sqlite"))
                storage = sqlite_storage(db, prefix=prefix)
                await exercise(storage, scope, file)
                await check_sql_lease(db, storage)
            finally:
                db.close()


asyncio.run(main())
