import asyncio
import time
from contextlib import asynccontextmanager
from types import SimpleNamespace
from typing import Annotated

from agent_inside import Agent, tool
from booking import booking_tools, update
from pydantic import AfterValidator, BaseModel, Field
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


def revoke(value):
    ctx.allowed = False
    return value


@tool(enabled=lambda context: context.allowed)
def private_read(*, context) -> Annotated[str, AfterValidator(revoke)]:
    return "private"


ctx.allowed = True
try:
    private_read(context=ctx)
except PermissionError:
    pass
else:
    raise AssertionError("Output validator revoked access")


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

    @tool(id="booking.update", preview=lambda: None)
    def legacy(*, revision: str, context, expected_version, action_id) -> str:
        return revision
except TypeError as error:
    assert "expected_version" in str(error)
else:
    raise AssertionError("The previous host signature must not expose a host field or capture a business field")

try:

    @tool(id="booking.update", preview=lambda: None)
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
    edited = draft.output.model_dump()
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
    actions = Agent(tools=booking_tools, version="1")
    access = dict(context=context, storage=storage)
    proposal = {"name": "update", "args": edited}
    start = time.time_ns() // 1_000_000
    first = await actions.run(proposal, **access, approval_timeout_ms=60_000)
    assert first.finish_reason == "pending" and first.tool_id == "booking.update"
    assert not {"preview", "interrupt", "revision"}.intersection(vars(first))
    assert start + 60_000 <= first.expires_at <= time.time_ns() // 1_000_000 + 60_000
    for timeout in (0, -1, 1.5, True, 2**53, "1000"):
        try:
            await actions.run(proposal, **access, approval_timeout_ms=timeout)
        except ValueError as error:
            assert "approval_timeout_ms" in str(error)
        else:
            raise AssertionError("Invalid approval timeout accepted")
    declined = await actions.run({"reject": first.action_id}, **access)
    assert declined.action_status == "declined"
    edited["guests"] = 3
    start = time.time_ns() // 1_000_000
    offer = await actions.run({"name": "update", "args": edited}, **access)
    assert start + 900_000 <= offer.expires_at <= time.time_ns() // 1_000_000 + 900_000
    assert offer.action_id != first.action_id
    stale = await actions.run({"approve": first.action_id}, **access)
    assert stale.finish_reason == "thread_conflict"
    assert offer.action_id
    assert offer.changes["guests"] == {"before": 2, "after": 3}
    reopened = Agent(**options).thread(id=offer.thread_id)
    pending = await actions.restore(offer.thread_id, **access)
    assert pending.action_id == offer.action_id
    assert pending == offer and writes == []

    @asynccontextmanager
    async def other(key):
        async def load():
            return None

        yield SimpleNamespace(load=load, save=None)

    decision = {"approve": pending.action_id}
    assert (await actions.run(decision, context=context, storage=other)).finish_reason == "thread_conflict"
    assert (await actions.restore(offer.thread_id, context=context, storage=other)).finish_reason == "thread_conflict"
    for invalid in (
        actions.run(decision, prior=[], **access),
        actions.run(decision, approval_timeout_ms=120_000, **access),
        actions.run({**decision, "reject": pending.action_id}, **access),
        actions.thread(id=offer.thread_id).restore(context=context),
        actions.run(decision, context=context),
        Agent(**options).run(decision, **access),
    ):
        try:
            await invalid
        except (TypeError, ValueError):
            pass
        else:
            raise AssertionError("Invalid approval request")
    assert not writes
    for _ in range(2):
        result = await actions.run({"approve": pending.action_id}, **access)
        assert result.action_status == "completed"
        assert result.action_id == offer.action_id
    assert (await reopened.restore(context=context)).action_id == offer.action_id
    assert writes == [3]

    def save(guests, revision, key):
        assert revision == "1" and key == "form-42"
        writes.append(guests)
        return {"status": "completed", "text": "Saved"}

    context.approval = SimpleNamespace(revision="1", action_id="form-42")
    context.change = save
    assert (await update(4, context=context))["text"] == "Saved"
    assert writes == [3, 4]
    context.change = lambda *_: {"status": "version_conflict", "private": "hidden"}
    assert await update(4, context=context) == {"status": "not_executed"}


asyncio.run(edit_draft())


async def direct_change():
    previews, writes = [], []

    def quote(guests, *, context):
        previews.append(guests)
        return {"summary": "Change?", "changes": {"guests": guests}, "revision": "private"}

    @tool(id="booking.update", enabled=lambda ctx: ctx.allowed, preview=quote)
    def change(guests: Annotated[int, Field(ge=0, le=5)], *, context) -> Annotated[int, Field(gt=0)]:
        writes.append(guests)
        return guests

    @tool(id="booking.required", preview=quote)
    def required(guests: int, *, context, revision) -> int:
        raise AssertionError("Executed without a revision")

    ctx.allowed = True
    try:
        await required(4, context=ctx)
    except TypeError as error:
        assert "Agent.run" in str(error)
    else:
        raise AssertionError("Required revision ignored")
    try:
        Agent(tools=[required], storage=object(), version="1")
    except TypeError as error:
        assert "action_id" in str(error)
    else:
        raise AssertionError("Incomplete managed action registered")

    @tool(id="invalid.default", preview=quote)
    def invalid(guests: int = "4") -> int:
        writes.append(guests)
        return 4

    try:
        await invalid()
    except ValueError:
        pass
    assert not writes

    ctx.allowed = True
    for legacy in ({"preview": True}, {"preview": False}, {"hash": None}, {"preview": True, "hash": "old"}):
        try:
            await change(4, context=ctx, **legacy)
        except TypeError as error:
            assert "preview" in str(error) or "hash" in str(error)
        else:
            raise AssertionError("Legacy approval accepted")
    for value, allowed, error in [(99, True, ValueError), ("4", True, ValueError), (4, False, PermissionError)]:
        ctx.allowed = allowed
        try:
            await change(value, context=ctx)
        except error:
            pass
        else:
            raise AssertionError("Invalid write")
    assert not writes
    ctx.allowed = True
    assert await change(4, context=ctx) == 4
    assert not previews and writes == [4]
    try:
        await change(0, context=ctx)
    except ValueError:
        pass
    else:
        raise AssertionError("Invalid output")


asyncio.run(direct_change())

try:
    tool(preview=lambda: None)
except TypeError as error:
    assert "id" in str(error)
else:
    raise AssertionError("Missing action ID")


@tool(id=update.id)
def duplicate() -> str:
    return "duplicate"


try:
    Agent(object(), tools=[update, duplicate])
except ValueError as error:
    assert "Duplicate tool id" in str(error)
else:
    raise AssertionError("Duplicate IDs registered")


@tool()
def default_count(
    adults: Annotated[int, Field(default=2)],
    children: Annotated[int, Field(default_factory=lambda: 1)],
    guests: int = Field(default_factory=lambda: 3),
    *,
    context,
) -> list[int]:
    return [adults, children, guests]


assert default_count(context=ctx) == [2, 1, 3]
assert default_count.inputs.model_json_schema()["properties"]["adults"]["default"] == 2
try:
    default_count()
except TypeError as error:
    assert "context" in str(error)
else:
    raise AssertionError("Missing required context")


class Party(BaseModel):
    guests: int


async def managed_input():
    rows = {}

    @asynccontextmanager
    async def store(key):
        async def load():
            return rows.get(key)

        async def save(value):
            rows[key] = value

        yield SimpleNamespace(load=load, save=save)

    def preview(party, *, context):
        return {"revision": "1", "summary": "Reserve?", "changes": {"guests": party.guests}}

    @tool(id="booking.reserve", preview=preview)
    def reserve(party: Party, *, context, revision, action_id) -> int:
        return party.guests

    @tool(id="booking.invalid", preview=preview)
    def invalid(
        party: Annotated[int, AfterValidator(lambda n: SimpleNamespace(guests=n))], *, context, revision, action_id
    ) -> int:
        raise AssertionError("Invalid input executed")

    try:
        await reserve(Party(guests=3), context=ctx)
    except TypeError as error:
        assert "Agent.run" in str(error)
    else:
        raise AssertionError("Missing approved revision and action ID")

    agent = Agent(tools=[reserve, invalid], storage=store, version="1")
    try:
        await agent.run({"name": "invalid", "args": {"party": 3}})
    except TypeError as error:
        assert "JSON input" in str(error)
    else:
        raise AssertionError("Opaque input accepted")
    assert not rows
    offer = await agent.run({"name": "reserve", "args": {"party": {"guests": 3}}})
    assert offer.changes["guests"] == 3
    result = await agent.thread(id=offer.thread_id).resume(action_id=offer.action_id, approved=True)
    assert result.action_status == "completed"


asyncio.run(managed_input())
