"""Pause a Python approval after reading the offer and submit the same decision from Node."""

import asyncio
import os
import sqlite3
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from uuid import uuid4

from booking import update
from sqlite_store import SQLiteStorage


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
    assert len(writes) + contender.count(b"write") == 1, (writes, contender)
    assert contender == [b"busy"]
    assert await submit() == b""  # A later retry sees the receipt.
    assert (await update.restore(offer.thread_id, **options)).status == "executed"


async def check_lost_lease(client, storage):
    from redis.exceptions import ResponseError

    key = storage.prefix + ":stale"
    lock = "lock:" + key
    try:
        async with storage.with_lock(key):
            await storage.save(key, "original")
            # A new worker acquired the lock while this worker was paused.
            await client.set(lock, "successor", ex=30)
            try:
                await storage.save(key, "stale")
            except ResponseError as error:
                assert "Thread lock lost" in str(error)
            else:
                raise AssertionError("Stale save accepted")
    except ResponseError as error:
        assert "Thread lock lost" in str(error)
    else:
        raise AssertionError("Stale release accepted")
    assert await client.get(key) == b"original"
    assert await client.get(lock) == b"successor"


async def main():
    scope = str(uuid4())
    if url := os.getenv("TEST_REDIS_URL"):
        from agent_inside.redis import redis_storage
        from redis.asyncio import Redis

        async with Redis.from_url(url) as client:
            storage = redis_storage(client, prefix="agent-inside:" + scope)
            await exercise(storage, scope, "-")
            await check_lost_lease(client, storage)
    else:
        with TemporaryDirectory() as directory:
            file = str(Path(directory) / "threads.db")
            db = sqlite3.connect(file, autocommit=True)
            try:
                await exercise(SQLiteStorage(db, scope), scope, file)
            finally:
                db.close()


asyncio.run(main())
