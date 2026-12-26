"""Consumer frozen at 67ae76f6. Read the same recorded rows through the Python storage contract."""

import asyncio
import json
from copy import deepcopy
from pathlib import Path
from typing import Any, Literal
from unittest.mock import patch

from agent_inside import Agent, Message, Thread, tool

writes = 0


@tool(
    id="booking.update",
    preview=lambda guests, **kw: {"summary": "Update?", "changes": {"guests": guests}, "revision": "1"},
)
def update(guests: int, *, revision: str, action_id: str) -> int:
    """Update booking."""
    global writes
    assert revision == "1" and action_id
    writes += 1
    return guests


class Store:
    def __init__(self, row: dict[str, Any]) -> None:
        self.thread_id = json.loads(row["state"])["id"]
        for message in row["messages"]:
            message["message_id"] = message.pop("messageId")
        if notes := row.get("compression"):
            notes["message_id"] = notes.pop("messageId")
        self.row: Thread = Thread(state=row["state"], messages=row["messages"], version=row["version"])
        if notes:
            self.row["compression"] = notes

    async def load(self, key: str) -> Thread:
        assert key == self.thread_id
        return deepcopy(self.row)

    async def save(self, key: str, thread: Thread, added: list[Message]) -> bool:
        assert key == self.thread_id and thread["version"] == self.row["version"]
        self.row = {**thread, "version": thread["version"] + 1}
        return True


class Model:
    def generate(self, *args: Any, **kwargs: Any) -> dict[str, str]:
        assert "Terrace" in str(kwargs["history"])
        return {"text": "Continued"}

    def review(self, *args: Any, **kwargs: Any) -> str:
        return "accept"


async def main() -> None:
    agent = Agent(Model(), tools=[update], version="1")
    for key, row in json.loads(Path(__file__).with_name("threads.json").read_text()).items():
        storage = Store(row)
        result = await agent.restore(storage.thread_id, storage=storage)
        assert storage.row["version"] == row["version"]
        if key in ("chat", "compressed"):
            assert result.status == "completed" and result.output == "OK"
            assert result.history[-2]["content"] == ("Table?" if key == "chat" else "Time?")
            if key == "compressed":
                assert (await agent.run("Where?", thread_id=storage.thread_id, storage=storage)).output == "Continued"
        elif key == "claimed":
            assert result.status == "outcome_unknown"
        else:
            assert result.status == ("pending" if key == "pending" else "executed")
            before = writes
            action_id = json.loads(row["state"])["action"]["id"]
            assert result.action_id == action_id
            decision: Literal["approve", "reject"] = "reject" if key == "pending" else "approve"
            reply = await agent.run(action_id=action_id, action=decision, storage=storage)
            assert reply.status == ("rejected" if key == "pending" else "executed")
            assert writes == before == 0


with patch("time.time_ns", return_value=1_800_000_001_000_000_000):
    asyncio.run(main())
