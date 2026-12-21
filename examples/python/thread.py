"""Continue a conversation after reopening SQLite. One process, no network or credentials."""

import asyncio
import json
import sqlite3
from contextlib import asynccontextmanager, closing
from pathlib import Path
from tempfile import TemporaryDirectory

from agent_inside import Agent


def sqlite_store(path):
    # One writer process. For multiple workers use a distributed per-thread lock.
    lock = asyncio.Lock()

    @asynccontextmanager
    async def store(key):
        async with lock:
            with closing(sqlite3.connect(path, autocommit=True)) as db:
                db.execute("CREATE TABLE IF NOT EXISTS chats (id TEXT PRIMARY KEY, body TEXT)")

                class Row:
                    async def load(self):
                        row = db.execute("SELECT body FROM chats WHERE id=?", (key,)).fetchone()
                        return json.loads(row[0]) if row else None

                    async def save(self, snapshot):
                        db.execute("INSERT OR REPLACE INTO chats VALUES (?,?)", (key, json.dumps(snapshot)))

                yield Row()

    return store


class Online:
    def generate(self, question, *, history, **options):
        if history:
            assert history[-1]["assistant"] == "Four seats."
            return {"text": "Yes, four."}
        assert question == "How many seats?"
        return {"text": "Four seats."}

    def review(self, *args, **options):
        return "accept"


async def main():
    with TemporaryDirectory() as directory:
        path = Path(directory) / "bookings.db"
        agent = Agent(Online(), storage=sqlite_store(path))
        thread = agent.thread()
        print((await thread.run("How many seats?")).text)
        restored = Agent(Online(), storage=sqlite_store(path))
        print((await restored.run("Was that four?", thread_id=thread.id)).text)


if __name__ == "__main__":
    asyncio.run(main())
