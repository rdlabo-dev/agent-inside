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
            return rows.get(key)

        async def save(data):
            rows[key] = data

        yield SimpleNamespace(load=load, save=save)

    def change(guests, revision, key):
        assert revision == "1" and key
        writes.append(guests)
        return {"status": "completed", "text": "Updated"}

    context = SimpleNamespace(can_change=True, current=lambda: (1, 2), change=change)
    options = dict(tools=booking_tools, storage=storage, version="1")
    offer = await Agent(**options).run({"name": "update", "args": edited}, context=context)
    assert offer.interrupt.preview["changes"]["guests"] == {"before": 2, "after": 3}
    reopened = Agent(**options).thread(id=offer.thread_id)
    pending = await reopened.restore(context=context)
    assert pending.interrupt == offer.interrupt and writes == []
    for _ in range(2):
        result = await reopened.resume(interrupt_id=pending.interrupt.id, approved=True, context=context)
        assert result.action_status == "completed"
    assert writes == [3]


asyncio.run(edit_draft())
