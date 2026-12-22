import asyncio
import json
import os
import sqlite3
import sys
from contextlib import asynccontextmanager
from pathlib import Path

from agent_inside import Agent
from booking import booking_tools

directory, mode, *ids = sys.argv[1:]
db = sqlite3.connect(Path(directory) / "app.db", isolation_level=None)
lock = sqlite3.connect(Path(directory) / "lock.db", isolation_level=None)


@asynccontextmanager
async def storage(key):
    class Row:
        async def load(self):
            row = db.execute("SELECT body FROM chats WHERE id=?", (key,)).fetchone()
            return json.loads(row[0]) if row else None

        async def save(self, snapshot):
            if mode == "before-save":
                os._exit(85)
            db.execute("INSERT OR REPLACE INTO chats VALUES (?,?)", (key, json.dumps(snapshot)))
            if mode == "after-save":
                os._exit(85)

    lock.execute("BEGIN IMMEDIATE")
    try:
        yield Row()
    finally:
        lock.rollback()


def confirmation(guests):
    return {"status": "completed", "text": f"Booking updated for {guests}"}


class Booking:
    can_change = not mode.endswith("revoked")

    reads = 0

    def current(self):
        self.reads += 1
        return db.execute("SELECT version, guests FROM booking ORDER BY version DESC LIMIT 1").fetchone()

    def change(self, guests, revision, key):
        db.execute("INSERT INTO attempts DEFAULT VALUES")
        if mode == "cancelled":
            db.execute("INSERT INTO cancelled VALUES (?)", (key,))
        if mode in ("unconfirmed", "cancelled"):
            os._exit(86)
        assert self.can_change and mode in ("approve", "lost")
        row = db.execute(
            """INSERT INTO booking SELECT version+1,?,? FROM booking
            WHERE version=? AND version=(SELECT MAX(version) FROM booking) AND ? BETWEEN 1 AND 4""",
            (guests, key, revision, guests),
        )
        if not row.rowcount:
            return {"status": "version_conflict"}
        if mode == "lost":
            os._exit(86)
        return confirmation(guests)

    def receipt(self, key):
        assert self.can_change and mode == "restore"
        if db.execute("SELECT 1 FROM cancelled WHERE key=?", (key,)).fetchone():
            return "not_executed"
        row = db.execute("SELECT guests FROM booking WHERE receipt=?", (key,)).fetchone()
        return confirmation(row[0]) if row else "unknown"


script = json.loads(ids[1]) if mode == "ask" else None


class Model:
    step = reviews = 0

    def generate(self, question, *, history, **kwargs):
        assert script
        self.step += 1
        if script.get("absent"):
            assert script["absent"] not in json.dumps(history)
        if script.get("prior"):
            assert script["prior"] in json.dumps(history), history
        if script.get("compare") and self.step <= 4:
            return {"calls": [{"name": "tables", "args": {"guests": self.step}}]}
        if "reply" in script and not script.get("tool"):
            return {"text": script["reply"]}
        if history and "result" in history[-1] and not script.get("compare"):
            if "reply" in script:
                return {"text": script["reply"]}
            result = history[-1]["result"]
            return {"text": json.dumps(result["totalJPY"] if script["priceOnly"] else result)}
        if script.get("compare"):
            assert list(kwargs["tools"]) == ["update"]
        else:
            assert script["tool"] in kwargs["tools"], kwargs["tools"]
        return {"calls": [{"name": script["tool"], "args": script["args"]}]}

    def review(self, *args, **kwargs):
        assert script
        self.reviews += 1
        return "accept"


async def request():
    context = Booking()
    model = Model() if script else None
    agent = Agent(model, tools=booking_tools, storage=storage, version="booking-v1")
    thread = agent.thread(id=ids[0] if ids and ids[0] else None)
    if script:
        result = await thread.run(script["question"], context=context)
        assert result.action_status is None
        if script.get("compare"):
            change = script["tool"] == "update"
            assert (model.step, model.reviews, context.reads) == (5, 5 if change else 4, int(change))
            if not change:
                assert result.finish_reason == "max_steps" and result.text is None
                return [result.thread_id, result.finish_reason]
        if result.interrupt:
            return [result.thread_id, result.action_id, result.interrupt.preview["changes"]]
        assert result.finish_reason == "completed", result
        return [result.thread_id, result.text if "reply" in script else json.loads(result.text)]
    if mode.startswith("restore"):
        state = await thread.restore(context=context)
        if state.action_status == "completed":
            assert state.text == "Booking updated for 4"
            assert db.execute("SELECT guests FROM booking WHERE receipt=?", (state.action_id,)).fetchone()[0] == 4
        if state.interrupt:
            return [state.action_id, state.interrupt.preview["changes"]]
        return state.action_status or (None if state.finish_reason == "completed" else state.finish_reason)
    assert mode in (
        "approve",
        "decline",
        "revoked",
        "stale",
        "before-save",
        "after-save",
        "unconfirmed",
        "cancelled",
        "lost",
    )
    result = await thread.resume(action_id=ids[1], approved=mode != "decline", context=context)
    if mode in ("revoked", "stale"):
        assert not result.interrupt and not result.action_status and result.finish_reason == "thread_conflict", result
        return "blocked"
    if result.interrupt:
        return [result.action_id, result.interrupt.preview["changes"]]
    assert result.finish_reason == "completed", result
    return result.action_status


print(json.dumps(asyncio.run(request())))
