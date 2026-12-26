"""Replay Python 3d823c4c rows and exchange HTTP responses with the Node consumer."""

import asyncio
import json
import subprocess
from copy import deepcopy
from functools import partial
from pathlib import Path
from unittest.mock import patch

import httpx2
from agent_inside import Agent, tool
from agent_inside.mcp import create_mcp_server

here = Path(__file__).parent


calls = []


def forbidden(*args, **kwargs):
    calls.append(args)
    raise AssertionError("Unexpected action")


@tool(id="booking.update", preview=forbidden)
def update(guests: int) -> int:
    """Change guests."""
    forbidden()


@tool(enabled=True)
def region(name: str) -> str:
    """Get region."""
    return name


class Model:
    def generate(self, question, **kwargs):
        assert "Change to four" in str(kwargs["history"])
        return {"text": "Continued"}

    def review(self, *args, **kwargs):
        return "accept"


class Store:
    def __init__(self):
        self.rows = {}
        for row in json.loads((here / "python-3d823c4c.json").read_text()).values():
            self.rows[json.loads(row["state"])["id"]] = row

    async def load(self, key):
        return deepcopy(self.rows[key])

    async def save(self, key, row, added):
        if self.rows[key]["version"] != row["version"]:
            return False
        self.rows[key] = dict(row, version=row["version"] + 1)
        return True


async def main():
    agent = Agent(Model(), tools=[update], version="1")
    store = Store()
    server = create_mcp_server("demo", version="1", tools=[region], allowed_hosts=["demo.test"])
    cases = json.loads((here / "replay.json").read_text())
    responses = []
    async with server.router.lifespan_context(server):
        for path, headers, body, *_ in cases:
            app = server if path == "mcp" else partial(agent.handle, storage=store)
            async with httpx2.AsyncClient(transport=httpx2.ASGITransport(app=app)) as client:
                response = await client.post("https://demo.test/" + path, headers=headers, json=body)
                responses.append([response.status_code, response.headers["content-type"].split(";")[0], response.text])
    assert not calls
    other = subprocess.check_output(["node", here / "replay.mjs"], input=json.dumps(responses), text=True)
    for (status, mime, body), (*_, code, media, expected) in zip(json.loads(other), cases, strict=True):
        assert (status, mime) == (code, media), body
        if mime == "text/event-stream":
            body = body.replace("\r\n", "\n")
            assert body.endswith("\n\n"), body
            frames = body.strip().split("\n\n")
            event = "error" if "error" in expected else "result"
            assert len(frames) == 1 and frames[0].startswith(f"event: {event}\n"), body
            body = frames[0].split("data: ", 1)[1]
        value = json.loads(body)
        if "jsonrpc" in expected:
            assert "error" not in value and value["result"].get("isError", False) is False
            assert value["result"]["structuredContent"] == "East"
        assert expected.items() <= value.items(), value
        assert "usage" not in value
        if value.get("status") == "outcome_unknown":
            assert "actionId" not in value


with patch("time.time_ns", return_value=1800000900000000000):
    asyncio.run(main())
