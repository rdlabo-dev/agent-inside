import asyncio
from contextlib import asynccontextmanager
from types import SimpleNamespace

from agent_inside import Agent, tool
from booking import booking_tools, update
from tools import booking, calls, tables

assert tables(4) == {"times": ["19:00", "20:00"], "totalJPY": 20000}
try:
    tables("4")
except ValueError:
    pass
else:
    raise AssertionError("Invalid count")
assert calls == [4]
ctx = SimpleNamespace(allowed=True)
assert booking(context=ctx) == ["19:00"]
ctx.allowed = False
try:
    booking(context=ctx)
except PermissionError:
    pass
else:
    raise AssertionError("Access revoked")


@tool()
def bad() -> list[str]:
    return [123]


try:
    bad()
except ValueError:
    pass
else:
    raise AssertionError("Invalid output")


@tool()
def read_id(action_id: str) -> str:
    return action_id


assert read_id("business") == "business"
assert set(update.inputs.model_fields) == {"guests"}
try:

    @tool(preview=lambda: None, reconcile=lambda: None)
    def legacy(*, revision: str, context, expected_version, action_id) -> str:
        return revision
except TypeError as error:
    assert "expected_version" in str(error)
else:
    raise AssertionError("The previous host signature must not expose a host field or capture a business field")

try:

    @tool(preview=lambda: None, reconcile=lambda: None)
    def ambiguous(action_id: str, *, context, revision) -> str:
        return action_id
except TypeError as error:
    assert "action_id" in str(error)
else:
    raise AssertionError("Host arguments must be keyword-only")


async def edit_draft():
    def generate(question, *, tools, output, **kwargs):
        assert not tools and "guests" in output["properties"]
        return {"text": '{"guests":4}'}

    draft = await Agent(SimpleNamespace(generate=generate)).run(
        "Add two guests", ephemeral={"guests": 2}, output=update.inputs
    )
    assert draft.output.guests == 4
    edited = {**draft.output.model_dump(), "guests": 3}
    rows, writes = {}, []

    @asynccontextmanager
    async def storage(key):
        async def load():
            edited["guests"] = 4  # Another edit while the original submission waits for storage.
            return rows.get(key)

        async def save(data):
            rows[key] = data

        yield SimpleNamespace(load=load, save=save)

    def change(guests, revision, key):
        assert revision == "1" and key == offer.action_id
        writes.append(guests)
        return {"status": "completed", "text": "Updated"}

    context = SimpleNamespace(can_change=True, current=lambda: (1, 2), change=change)
    options = dict(tools=booking_tools, storage=storage, version="1")
    offer = await Agent(**options).run({"name": "update", "args": edited}, context=context)
    assert offer.action_id
    assert offer.interrupt.preview["changes"]["guests"] == {"before": 2, "after": 3}
    reopened = Agent(**options).thread(id=offer.thread_id)
    pending = await reopened.restore(context=context)
    assert pending.action_id == offer.action_id
    assert pending.interrupt == offer.interrupt and writes == []
    for _ in range(2):
        result = await reopened.resume(action_id=pending.action_id, approved=True, context=context)
        assert result.action_status == "completed"
        assert result.action_id == offer.action_id
    assert (await reopened.restore(context=context)).action_id == offer.action_id
    assert writes == [3]


asyncio.run(edit_draft())
