"""Quote, approve and recover a booking change offline for a single guest."""

import asyncio
import json
import sqlite3
from contextlib import asynccontextmanager, closing
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace

from agent_inside import Agent, tool


def receipt_key(owner, thread_id, run_id):
    return json.dumps([owner, thread_id, run_id])


class Journal:
    """A single demo shop with one writer. Match the full pending record on claim."""

    def __init__(self, db, owner, thread_id, run_id):
        self.db = db
        self.key = receipt_key(owner, thread_id, run_id)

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
        return dict(claimed=record, authorized=True, valid=True, revision=str(current(self.db)[0]))

    def reconcile(self, call):
        row = self.db.execute("SELECT guests FROM booking WHERE receipt=?", (self.key,)).fetchone()
        if not row or row[0] != call["args"]["guests"]:
            return {"status": "unknown"}
        return {"status": "completed", "text": f"Booking updated for {row[0]} guests. Total ¥{total(row[0]):,}."}


def sqlite_store(db):
    lock = asyncio.Lock()

    @asynccontextmanager
    async def store(scope, key):
        owner = json.dumps(scope)

        class Row:
            def journal(self, run_id):
                return Journal(db, scope, key, run_id)

            async def load(self):
                row = db.execute("SELECT body FROM chats WHERE owner=? AND id=?", (owner, key)).fetchone()
                return json.loads(row[0]) if row else None

            async def save(self, snapshot):
                with db:
                    db.execute("INSERT OR REPLACE INTO chats VALUES (?,?,?)", (owner, key, json.dumps(snapshot)))

        async with lock:
            yield Row()

    return store


def current(db):
    return db.execute("SELECT version, guests FROM booking ORDER BY version DESC LIMIT 1").fetchone()


def total(guests):
    if not 1 <= guests <= 6:
        raise ValueError("Expected one to six guests")
    return 3500 + 4000 * guests


def preview(guests: int, *, context):
    version, before = current(context.db)
    return {
        "revision": str(version),
        "summary": "Change booking A for December 24?",
        "changes": {
            "guests": {"before": before, "after": guests},
            "totalJPY": {"before": total(before), "after": total(guests)},
        },
    }


@tool(preview=preview, preview_in_chat=True)
def update(guests: int, *, context, expected_version, idempotency_key):
    """Change the party size of the selected booking"""
    with context.db:
        result = context.db.execute(
            """INSERT INTO booking SELECT version + 1, ?, ? FROM booking
               WHERE version=? AND version=(SELECT MAX(version) FROM booking)
               AND ? BETWEEN 1 AND 6 ON CONFLICT(receipt) DO NOTHING""",
            (guests, receipt_key(context.owner, context.thread_id, idempotency_key), expected_version, guests),
        )
        if result.rowcount != 1:
            return {"status": "version_conflict"}
    raise OSError("response lost after commit")


class Provider:
    def generate(self, question, *, history, **kwargs):
        if question == "What would four cost?":
            if not history:
                return {"calls": [{"name": "preview_update", "args": {"guests": 4}}]}
            price = history[-1]["results"][0]["changes"]["totalJPY"]["after"]
            return {"text": f"Quote for four: ¥{price:,}."}
        assert question == "Change my booking to three"
        return {"calls": [{"name": "update", "args": {"guests": 3}}]}

    def review(self, question, proposal, **context):
        return "accept"


async def main(path):
    # Fixed tenant, guest, venue, booking and membership revision for this demo.
    owner = ["tenant", "guest", "restaurant", "A", "member-1"]
    with closing(sqlite3.connect(path)) as db:
        db.execute("CREATE TABLE chats(owner TEXT, id TEXT, body TEXT, PRIMARY KEY(owner,id))")
        db.execute("CREATE TABLE requests(id TEXT PRIMARY KEY, body TEXT NOT NULL)")
        db.execute("CREATE TABLE booking(version INTEGER PRIMARY KEY, guests INTEGER, receipt TEXT UNIQUE)")
        db.execute("INSERT INTO booking VALUES (1, 2, NULL)")
        db.commit()
        agent = Agent(Provider(), tools=[update]).threads(sqlite_store(db), version="booking-v1")
        thread = agent.thread(scope=owner)
        request = SimpleNamespace(db=db, owner=owner, thread_id=thread.id)
        quote = await thread.run("What would four cost?", run_id="quote", context=request)
        assert quote.text == "Quote for four: ¥19,500." and quote.interrupt is None
        assert current(db) == (1, 2)
        print(quote.text, "Booking still for two.")

        run_id = "change-1"
        turn = await thread.run("Change my booking to three", run_id=run_id, context=request)
        assert turn.interrupt.preview["changes"] == {
            "guests": {"before": 2, "after": 3},
            "totalJPY": {"before": 11500, "after": 15500},
        }
        assert current(db) == (1, 2)
        changes = turn.interrupt.preview["changes"]
        guests, total = changes["guests"], changes["totalJPY"]
        print(
            f"Awaiting approval: {guests['before']} → {guests['after']} guests, "
            f"¥{total['before']:,} → ¥{total['after']:,}."
        )
        # Simulate the guest approving this exact preview.
        try:
            await thread.resume(interrupt_id=turn.interrupt.id, approved=True, context=request)
        except OSError:
            pass
        else:
            raise AssertionError("expected a lost response")

    with closing(sqlite3.connect(path)) as db:
        agent = Agent(None, tools=[update]).threads(sqlite_store(db), version="booking-v1")
        restored = agent.thread(id=thread.id, scope=owner)
        request = SimpleNamespace(db=db, owner=owner, thread_id=thread.id)
        blocked = await restored.run("Change to five", run_id=run_id, context=request)
        assert blocked.error_code == "thread_conflict"
        result = await restored.recover(run_id, context=request, limits={"token_budget": 0})
        assert result.text == "Booking updated for 3 guests. Total ¥15,500." and result.usage.total_tokens == 0
        replay = await restored.resume(interrupt_id=turn.interrupt.id, approved=True, context=request)
        assert replay.finish_reason == "completed" and replay.run_id == run_id and replay.usage.total_tokens == 0
        assert current(db) == (2, 3)
        assert db.execute("SELECT COUNT(receipt) FROM booking").fetchone()[0] == 1
        print("Approval retried. One change saved for three guests.")


if __name__ == "__main__":
    with TemporaryDirectory() as directory:
        asyncio.run(main(Path(directory) / "shop.sqlite"))
