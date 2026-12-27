"""Pause a Python approval after reading the offer and submit the same decision from Node."""

import asyncio
import os
import sqlite3
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest import TestCase
from uuid import uuid4

from agent_inside import Agent, AgentError
from booking import update
from messages import restore
from sqlite_store import SQLiteStorage


async def exercise(storage, scope, file):
    writes = []

    def change(guests, revision, key):
        writes.append(key)
        return {"status": "completed", "text": "Updated"}

    context = SimpleNamespace(can_change=True, current=lambda: (1, 2), change=change)
    options = dict(context=context, storage=storage)
    offer = await update(4, **options)

    # A different SDK can compress the previous turns and append without renumbering.
    def answer(question, **kwargs):
        return {"text": "OK"}

    chat = Agent(SimpleNamespace(generate=answer))
    first = await chat.run("a" * 9000, storage=storage)
    suffix = "\0only if free" if file != "-" else ""
    await chat.run("b" * 9000 + suffix, thread_id=first.thread_id, storage=storage)

    async def submit():
        child = await asyncio.create_subprocess_exec(
            "node",
            str(Path(__file__).with_name("approve.mjs")),
            file,
            scope,
            offer.action_id,
            first.thread_id,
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
    with TestCase().assertRaises(AgentError) as conflict:
        await update(action_id=offer.action_id, action="approve", **options)
    storage.load = load
    assert conflict.exception.reason == "thread_conflict"
    assert writes == [] and contender == [b"write"]
    assert await submit() == b""  # A later retry sees the receipt.
    row = await load(first.thread_id)
    compression = row["compression"]
    assert type(compression) is dict
    assert compression["message_id"] == 2 and compression["summary"] == "Earlier"
    assert [m["message_id"] for m in row["messages"]] == [3, 4, 5, 6]
    restored = await chat.restore(first.thread_id, storage=storage)
    assert restored.output == "Updated chat"
    assert (await update.restore(offer.thread_id, **options)).status == "executed"
    return first.thread_id


async def check_owner(owner, other, key):
    original = await owner.load(key)
    assert await other.load(key) is None
    for version in (0, original["version"]):
        assert not await other.save(key, dict(state="replacement", version=version, messages=[]), [])
    assert await owner.load(key) == original


async def main():
    for invalid in ("NaN", "Infinity", "-Infinity"):
        raw = '{"messageId":2,"summary":"Earlier","goals":[],"extra":' + invalid + "}"
        assert restore(("state", 1, raw), []) == {"state": "state", "version": 1, "messages": []}

    wrong_key = '{"message_id":2,"summary":"Wrong wire key","goals":[]}'
    assert "compression" not in restore(("state", 1, wrong_key), [])
    future = '{"version":2,"format":"future"}'
    assert restore(("state", 1, future), [])["compression"] == {"version": 2, "format": "future"}

    scope = str(uuid4())
    prefix = "agent-inside:" + scope

    def schema(name):
        return (Path(__file__).parents[1] / (name + ".sql")).read_text()

    if url := os.getenv("TEST_MYSQL_URL"):
        from urllib.parse import urlparse

        import aiomysql
        from mysql_store import MySQLStorage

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
                for statement in schema("mysql").split(";"):
                    if statement.strip():
                        await cursor.execute(statement)
            storage = MySQLStorage(pool, scope)
            key = await exercise(storage, scope, "-")
            await check_owner(storage, MySQLStorage(pool, "another-user"), key)
    elif url := os.getenv("TEST_POSTGRES_URL"):
        import asyncpg
        from postgres_store import PostgresStorage

        async with asyncpg.create_pool(url) as pool:
            await pool.execute((Path(__file__).parents[2] / "typescript/serverless-nestjs/threads.sql").read_text())
            storage = PostgresStorage(pool, scope)
            key = await exercise(storage, scope, "-")
            await check_owner(storage, PostgresStorage(pool, "another-user"), key)
    elif url := os.getenv("TEST_REDIS_URL"):
        from agent_inside.redis import redis_storage
        from redis.asyncio import Redis
        from redis.exceptions import ResponseError

        async with Redis.from_url(url) as client:
            storage = redis_storage(client, prefix=prefix)
            # A partial hash must never look like a new thread.
            key = prefix + ":partial"
            await client.hset(key, "state", "existing")
            with TestCase().assertRaises(ResponseError):
                await storage.save("partial", dict(state="replacement", version=0, messages=[]), [])
            assert await client.hget(key, "state") == b"existing"
            await exercise(storage, scope, "-")
    else:
        with TemporaryDirectory() as directory:
            file = str(Path(directory) / "threads.db")
            db = sqlite3.connect(file, autocommit=True)
            try:
                storage = SQLiteStorage(db, scope)
                key = await exercise(storage, scope, file)
                # A reader that saw version 2 can still finish after version 3 compressed the first pair.
                db.execute("BEGIN")
                try:
                    db.execute("UPDATE agent_inside_threads SET version=2 WHERE thread_id=?", (key,))
                    previous = await storage.load(key)
                    assert [m["message_id"] for m in previous["messages"]] == [1, 2, 3, 4]
                finally:
                    db.execute("ROLLBACK")
                await check_owner(storage, SQLiteStorage(db, "another-user"), key)
            finally:
                db.close()


asyncio.run(main())
