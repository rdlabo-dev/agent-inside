"""Pause a Python approval after reading the offer and submit the same decision from Node."""

import asyncio
import json
import os
import sqlite3
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest import TestCase
from uuid import uuid4

from agent_inside import Agent, AgentError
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
    if isinstance(compression, str):
        compression = json.loads(compression)
    assert compression.get("message_id", compression.get("messageId")) == 2 and compression["summary"] == "Earlier"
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


def opaque_artifacts():
    malformed = json.dumps({"message_id": 2, "summary": "Wrong wire key", "goals": []})
    future = '{"messageId": 2, "version": 2, "huge": 1' + "0" * 400 + ', "fraction": 0.12345678901234567890123456789}'
    return malformed, future


def read_json_scalar(text):
    try:
        stored = json.loads(text)
    except ValueError:
        return text
    return stored if isinstance(stored, str) else text


async def preserve_in_node(file, scope, key, raw_future):
    child = await asyncio.create_subprocess_exec(
        "node",
        str(Path(__file__).with_name("preserve.mjs")),
        file,
        scope,
        key,
        raw_future,
    )
    try:
        await asyncio.wait_for(child.communicate(), 15)
    finally:
        if child.returncode is None:
            child.kill()
            await child.wait()
    assert child.returncode == 0


async def check_opaque_notes(storage, file, scope, key, write_notes, read_notes):
    malformed, raw_future = opaque_artifacts()
    nonportable = (
        '{"messageId":2,"version":1,"summary":"Earlier","goals":[],"huge":1'
        + "0" * 30
        + ',"fraction":0.12345678901234567890123456789}'
    )
    await preserve_in_node(file, scope, key, "object")
    await write_notes(nonportable)
    assert (await storage.load(key))["compression"] == nonportable
    await preserve_in_node(file, scope, key, nonportable)
    assert await read_notes() == nonportable
    await write_notes(malformed)
    assert (await storage.load(key))["compression"] == malformed
    await write_notes(raw_future)
    assert (await storage.load(key))["compression"] == raw_future
    await preserve_in_node(file, scope, key, raw_future)
    assert await read_notes() == raw_future


async def main():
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

            async def write_notes(notes):
                async with pool.acquire() as db, db.cursor() as cursor:
                    await cursor.execute(
                        "UPDATE agent_inside_threads SET compression=%s WHERE user_id=%s AND thread_id=%s",
                        (json.dumps(notes, separators=(",", ":")), scope, key),
                    )

            async def read_raw_notes():
                async with pool.acquire() as db, db.cursor() as cursor:
                    await cursor.execute(
                        "SELECT CAST(compression AS CHAR) FROM agent_inside_threads WHERE user_id=%s AND thread_id=%s",
                        (scope, key),
                    )
                    return (await cursor.fetchone())[0]

            async def read_notes():
                return read_json_scalar(await read_raw_notes())

            stored = json.loads(await read_raw_notes())
            assert isinstance(stored, dict) and stored["messageId"] == 2
            await check_opaque_notes(storage, "-", scope, key, write_notes, read_notes)
    elif url := os.getenv("TEST_POSTGRES_URL"):
        import asyncpg
        from postgres_store import PostgresStorage

        async with asyncpg.create_pool(url) as pool:
            await pool.execute((Path(__file__).parents[2] / "typescript/serverless-nestjs/threads.sql").read_text())
            storage = PostgresStorage(pool, scope)
            key = await exercise(storage, scope, "-")
            await check_owner(storage, PostgresStorage(pool, "another-user"), key)

            async def write_notes(notes):
                await pool.execute(
                    "UPDATE agent_inside_threads SET compression=$1 WHERE user_id=$2 AND thread_id=$3",
                    json.dumps(notes, separators=(",", ":")),
                    scope,
                    key,
                )

            async def read_raw_notes():
                row = await pool.fetchrow(
                    "SELECT compression::text FROM agent_inside_threads WHERE user_id=$1 AND thread_id=$2",
                    scope,
                    key,
                )
                return row[0]

            async def read_notes():
                return read_json_scalar(await read_raw_notes())

            stored = json.loads(await read_raw_notes())
            assert isinstance(stored, dict) and stored["messageId"] == 2
            await check_opaque_notes(storage, "-", scope, key, write_notes, read_notes)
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
            key = await exercise(storage, scope, "-")
            await preserve_in_node("-", scope, key, "object")
            nonportable = {"messageId": 2, "version": 1, "summary": "Earlier", "goals": [], "huge": 10**20}
            raw_nonportable = json.dumps(nonportable, separators=(",", ":"))
            row = await storage.load(key)
            row["compression"] = nonportable
            assert await storage.save(key, row, [])
            assert (await storage.load(key))["compression"] == raw_nonportable
            await preserve_in_node("-", scope, key, raw_nonportable)
            assert (await storage.load(key))["compression"] == raw_nonportable

            _, raw_future = opaque_artifacts()
            row = await storage.load(key)
            row["compression"] = raw_future
            assert await storage.save(key, row, [])
            assert (await storage.load(key))["compression"] == raw_future
            await preserve_in_node("-", scope, key, raw_future)
            assert (await storage.load(key))["compression"] == raw_future
    else:
        with TemporaryDirectory() as directory:
            file = str(Path(directory) / "threads.db")
            db = sqlite3.connect(file, autocommit=True)
            try:
                storage = SQLiteStorage(db, scope)
                key = await exercise(storage, scope, file)
                # A reader that saw version 2 can still finish after version 3 compressed the first pair.
                assert db.execute(
                    "SELECT message_id FROM agent_inside_messages WHERE thread_id=? "
                    "AND added_version<=2 AND (removed_version IS NULL OR removed_version>2) ORDER BY message_id",
                    (key,),
                ).fetchall() == [(1,), (2,), (3,), (4,)]
                await check_owner(storage, SQLiteStorage(db, "another-user"), key)

                async def write_notes(notes):
                    db.execute(
                        "UPDATE agent_inside_threads SET compression=? WHERE user_id=? AND thread_id=?",
                        (notes, scope, key),
                    )

                async def read_notes():
                    return db.execute(
                        "SELECT compression FROM agent_inside_threads WHERE user_id=? AND thread_id=?", (scope, key)
                    ).fetchone()[0]

                await check_opaque_notes(storage, file, scope, key, write_notes, read_notes)
            finally:
                db.close()


asyncio.run(main())
