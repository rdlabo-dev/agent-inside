"""Approve a reservation, lose the response, then recover the receipt offline."""

import asyncio
import json
import sqlite3
from contextlib import asynccontextmanager, closing
from pathlib import Path
from tempfile import TemporaryDirectory

from agent_inside import Agent, ToolKind, tool


class Journal:
    """A single demo shop with one writer. Match the full pending record on claim."""

    def __init__(self, db, owner, thread_id, run_id):
        self.db = db
        self.key = json.dumps([owner, thread_id, run_id])

    def load(self):
        row = self.db.execute("SELECT body FROM requests WHERE id=?", (self.key,)).fetchone()
        return json.loads(row[0]) if row else None

    def replace(self, expected, record):
        with self.db:
            self.db.execute("BEGIN IMMEDIATE")
            if self.load() != expected:
                return False
            self.db.execute("INSERT OR REPLACE INTO requests VALUES (?, ?)", (self.key, json.dumps(record)))
            return True

    def pending(self, record):
        previous = self.load()
        if previous and previous["state"] != "pending":
            return False
        return self.replace(previous, record)

    def cancel(self, expected, record):
        return self.replace(expected, record)

    def claim(self, record):
        if not self.replace({**record, "state": "pending"}, record):
            return False
        # This fixture has one authorized owner and an unchanging catalog.
        return dict(claimed=record, authorized=True, valid=True, revision="v1")

    def reconcile(self, call):
        row = self.db.execute("SELECT sku FROM reservations WHERE id=?", (self.key,)).fetchone()
        if not row or row[0] != call["args"]["sku"]:
            return {"status": "unknown"}
        return {"status": "completed", "text": f"Reserved {row[0]}."}


def sqlite_store(db):
    lock = asyncio.Lock()

    @asynccontextmanager
    async def store(scope, key):
        class Row:
            def journal(self, run_id):
                return Journal(db, scope, key, run_id)

            async def load(self):
                row = db.execute("SELECT body FROM chats WHERE owner=? AND id=?", (scope, key)).fetchone()
                return json.loads(row[0]) if row else None

            async def save(self, snapshot):
                with db:
                    db.execute("INSERT OR REPLACE INTO chats VALUES (?,?,?)", (scope, key, json.dumps(snapshot)))

        async with lock:
            yield Row()

    return store


def preview(sku: str):
    return {"revision": "v1", "summary": "Reserve one bottle", "changes": {"sku": {"after": sku}}}


@tool(kind=ToolKind.ACTION, preview=preview)
def reserve(sku: str, *, context, expected_version):
    if expected_version != "v1":
        return {"status": "version_conflict"}
    with context.db:
        context.db.execute("INSERT INTO reservations VALUES (?, ?)", (context.key, sku))
    raise OSError("response lost after commit")


class Provider:
    def generate(self, question, **context):
        return {"calls": [{"name": "reserve", "args": {"sku": "red"}}]}

    def review(self, question, proposal, **context):
        return "accept"


async def main(path):
    owner = "shop/staff"
    with closing(sqlite3.connect(path)) as db:
        db.execute("CREATE TABLE chats(owner TEXT, id TEXT, body TEXT, PRIMARY KEY(owner,id))")
        db.execute("CREATE TABLE requests(id TEXT PRIMARY KEY, body TEXT NOT NULL)")
        db.execute("CREATE TABLE reservations(id TEXT PRIMARY KEY, sku TEXT NOT NULL)")
        agent = Agent(Provider(), tools=[reserve]).threads(sqlite_store(db), version="1")
        thread = agent.thread(scope=owner)
        turn = await thread.run("Reserve red", run_id="order-1")
        # Simulate the owner's decision on this exact preview.
        assert turn.interrupt.preview == {"summary": "Reserve one bottle", "changes": {"sku": {"after": "red"}}}
        request = Journal(db, owner, thread.id, turn.run_id)
        try:
            await thread.resume(interrupt_id=turn.interrupt.id, approved=True, context=request)
        except OSError:
            pass
        else:
            raise AssertionError("expected a lost response")

    with closing(sqlite3.connect(path)) as db:
        agent = Agent(None, tools=[reserve]).threads(sqlite_store(db), version="1")
        restored = agent.thread(id=thread.id, scope=owner)
        try:
            await restored.run("Reserve white", run_id=turn.run_id)
        except ValueError:
            pass
        else:
            raise AssertionError("unresolved request replaced")
        result = await restored.recover(turn.run_id, limits={"max_tokens": 0})
        assert result.text == "Reserved red." and result.usage.total_tokens == 0
        assert db.execute("SELECT count(*) FROM reservations").fetchone()[0] == 1
        print(result.text)


if __name__ == "__main__":
    with TemporaryDirectory() as directory:
        asyncio.run(main(Path(directory) / "shop.sqlite"))
