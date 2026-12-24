import asyncio
import json
import os
import sqlite3
import sys
from pathlib import Path
from unittest import TestCase

from agent_inside import Agent, AgentError
from booking import booking_tools
from turn import capture

directory, mode, *ids = sys.argv[1:]
db = sqlite3.connect(Path(directory) / "app.db", isolation_level=None)


class Storage:
    async def load(self, key):
        row = db.execute("SELECT body,version FROM chats WHERE id=?", (key,)).fetchone()
        return dict(state=row[0], version=row[1]) if row else None

    async def save(self, key, snapshot, version):
        if mode == "before-save":
            os._exit(85)
        if version == 0:
            write = db.execute("INSERT INTO chats VALUES (?,?,1) ON CONFLICT(id) DO NOTHING", (key, snapshot))
        else:
            write = db.execute(
                "UPDATE chats SET body=?,version=version+1 WHERE id=? AND version=?", (snapshot, key, version)
            )
        if mode == "after-save":
            os._exit(85)
        return write.rowcount == 1


storage = Storage()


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
        if script.get("correction") and self.step > 2:
            return {"text": script["correction"]}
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

    def review(self, question, proposal, **kwargs):
        assert script
        self.reviews += 1
        if script.get("correction") and proposal.get("answer") == script["reply"]:
            return "intent"
        return "accept"


async def request():
    context = Booking()
    model = Model()
    logger, turn = capture()
    agent = Agent(model, logger=logger, tools=booking_tools, version="booking-v1")

    if script:
        run = agent.run(
            script["question"],
            thread_id=ids[0] or None,
            context=context,
            storage=storage,
            approval_timeout_ms=script.get("approvalTimeoutMs"),
        )
        if script.get("compare") and script["tool"] != "update":
            with TestCase().assertRaises(RuntimeError):
                await run
            assert (model.step, model.reviews, context.reads) == (5, 4, 0)
            return [ids[0], turn["finishReason"]]
        result = await run
        if script.get("compare"):
            assert (model.step, model.reviews, context.reads) == (5, 5, 1)
        if result.status == "pending":
            return [result.thread_id, result.action_id, result.changes]
        assert result.status == "completed", result
        return [result.thread_id, result.output if "reply" in script else json.loads(result.output)]
    if mode.startswith("restore"):
        run = agent.restore(ids[0], context=context, storage=storage)
        if mode == "restore-revoked":
            with TestCase().assertRaises(RuntimeError):
                await run
            return turn["finishReason"]
        state = await run
        if state.status == "completed":
            assert state.history[-1] == {"role": "assistant", "content": state.output}
            return state.output
        if state.status == "executed":
            assert state.output == "Booking updated for 4"
            assert db.execute("SELECT guests FROM booking WHERE receipt=?", (state.action_id,)).fetchone()[0] == 4
        if state.status == "pending":
            assert state.history[-1]["role"] == "user"
            assert state.history[-1]["content"]
            return [state.action_id, state.changes]
        return state.status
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
    run = agent.run(
        action_id=ids[1], action="reject" if mode == "decline" else "approve", context=context, storage=storage
    )
    if mode in ("revoked", "stale"):
        with TestCase().assertRaises(RuntimeError):
            await run
        assert turn["finishReason"] == "thread_conflict"
        return "blocked"
    try:
        result = await run
    except AgentError as error:
        if mode == "approve" and error.reason == "thread_conflict":
            return "conflict"
        raise
    if result.status == "pending":
        return [result.action_id, result.changes]
    return result.status


print(json.dumps(asyncio.run(request())))
