"""Feed real Starlette responses into the public TypeScript client without a network."""

import asyncio
import json

from agent_inside import Agent, ProviderFailure, ToolKind, tool
from test_http import ChatHTTP
from test_journeys import Model, Stock, update
from thread_store import memory_store


@tool(kind=ToolKind.PROPOSAL)
def edit(count: int):
    raise AssertionError("A proposal cannot execute")


def revoked_read():
    class Reviewer(Model):
        allowed = True

        def review(self, *args, **kwargs):
            self.allowed = False
            return "accept"

    model = Reviewer({"calls": [{"name": "tables", "args": {"guests": 4}}]})

    @tool(kind=ToolKind.READ, enabled=lambda _: model.allowed)
    def tables(guests: int):
        raise AssertionError("Revoked read dispatched")

    return Agent(model, tools=[tables])


async def responses():
    for accept in ("application/json", "text/event-stream"):
        for name, agent, options in (
            ("revoked", revoked_read(), {}),
            ("failure", Agent(Model(*[ProviderFailure(status=429)] * 2)), {}),
            (
                "draft",
                Agent(Model({"calls": [{"name": "edit", "args": {"count": 4}}]}), tools=[edit]),
                {"serialize_proposal": lambda draft: draft["args"]},
            ),
            ("text", Agent(Model({"text": "four"})), {"thread_id": None}),
            (
                "structured",
                Agent(Model({"text": '{"count":4}'})).threads(memory_store()),
                {"output": Stock, "serialize": dict},
            ),
            (
                "approval",
                Agent(Model({"calls": [{"name": "update", "args": {"guests": 4}}]}), tools=[update]).threads(
                    memory_store(), version="1"
                ),
                {"context": {"revision": "1", "writes": []}},
            ),
        ):
            async with ChatHTTP().client(agent, options) as client:
                response = await client.post("/chat", json={"message": "four"}, headers={"accept": accept})
                if name not in ("failure", "revoked"):
                    response.raise_for_status()
                assert response.headers["content-type"].startswith(accept)
                print(json.dumps([name, accept, response.status_code, response.text]))


if __name__ == "__main__":
    asyncio.run(responses())
