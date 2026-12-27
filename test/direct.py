import asyncio
import logging
import time
from contextlib import redirect_stderr
from dataclasses import dataclass
from datetime import date
from decimal import Decimal
from inspect import Parameter, Signature
from io import StringIO
from types import MappingProxyType, SimpleNamespace
from typing import Annotated, Any, Literal
from unittest import TestCase
from unittest.mock import Mock
from uuid import UUID

from agent_inside import Agent, AgentError, VersionConflictError, memory_storage, tool
from booking import booking_tools, update
from pydantic import AfterValidator, AliasChoices, AliasPath, BaseModel, ConfigDict, Field, OnErrorOmit, model_validator
from tools import booking, calls, tables
from typing_extensions import TypedDict

assert tables(4) == {"times": ["19:00", "20:00"], "totalJPY": 20000}
try:
    tables("4")
except ValueError:
    pass
else:
    raise AssertionError("Invalid count")
assert calls == [4]
ctx = SimpleNamespace(allowed=True)
unused_store = Mock()
assert booking(context=ctx, storage=unused_store) == ["19:00"]
with TestCase().assertRaisesRegex(TypeError, "context"):
    booking(storage=unused_store)
with TestCase().assertRaises(ValueError):
    tables("4", storage=unused_store)
assert calls == [4]
assert not unused_store.mock_calls


@tool()
def capacity(storage: int) -> int:
    return storage


assert capacity(storage=4) == 4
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
def read_id(action_id: str, revision: int) -> tuple[str, int]:
    return action_id, revision


assert read_id("business", 3) == ("business", 3)
assert set(update.inputs.model_fields) == {"guests"}
with TestCase().assertRaisesRegex(TypeError, "context"):

    @tool()
    def ambiguous_context(context: str) -> str:
        return context


# Include old approval keywords so they cannot become caller-controlled action inputs.
for name in (
    "preview",
    "storage",
    "version",
    "action",
    "approval_timeout_ms",
    "hash",
    "expected_version",
    "approve",
    "reject",
):

    def field(**values) -> str:
        return values[name]

    field.__signature__ = Signature([Parameter(name, Parameter.KEYWORD_ONLY, annotation=str)])
    field.__annotations__[name] = str
    assert tool()(field)(**{name: "business"}) == "business"
    with TestCase().assertRaisesRegex(TypeError, name):
        tool(id="booking.update", preview=lambda **_: None)(field)


@tool(id="booking.update", preview=lambda **_: None)
def incomplete(*, revision: str) -> str:
    """Change the booking."""
    return revision


with TestCase().assertRaisesRegex(TypeError, "revision and action_id"):
    Agent(object(), tools=[incomplete], version="1")


try:

    @tool(id="booking.update", preview=lambda: None)
    def missing_annotation(*, revision: str, context, value, action_id) -> str:
        return revision
except TypeError as error:
    assert "annotation" in str(error)
else:
    raise AssertionError("Missing input annotation accepted")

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
    writes = []
    memory = memory_storage()

    async def load(key):
        edited["guests"] = 4  # Another edit while the original submission waits for storage.
        return await memory.load(key)

    storage = SimpleNamespace(load=load, save=memory.save)

    def change(guests, revision, key):
        assert revision == "1" and key == offer.action_id
        writes.append(guests)
        return {"status": "completed", "text": "Updated"}

    context = SimpleNamespace(can_change=True, current=lambda: (1, 2), change=change)
    assert not hasattr(update, "run")
    try:
        Agent(tools=booking_tools, version="1")
    except TypeError:
        pass
    else:
        raise AssertionError("Missing model accepted")
    access = dict(context=context, storage=storage, version="1")
    with TestCase().assertRaisesRegex(TypeError, "context"):
        await update(4, storage=unused_store)
    with redirect_stderr(StringIO()) as errors, TestCase().assertRaises(ValueError):
        await update("4", context=context, storage=memory_storage())
    assert not errors.getvalue()
    assert not unused_store.mock_calls and not writes
    start = time.time_ns() // 1_000_000
    first = await update(edited["guests"], **access, approval_timeout_ms=60_000)
    assert first.status == "pending" and first.tool_id == "booking.update"
    assert not {"preview", "interrupt", "revision"}.intersection(vars(first))
    assert start + 60_000 <= first.expires_at <= time.time_ns() // 1_000_000 + 60_000
    for timeout in (True, 2**53):
        try:
            await update(edited["guests"], **access, approval_timeout_ms=timeout)
        except ValueError as error:
            assert "approval_timeout_ms" in str(error)
        else:
            raise AssertionError("Invalid approval timeout accepted")
    declined, conflict = await asyncio.gather(
        update(action_id=first.action_id, action="reject", **access),
        update(action_id=first.action_id, action="approve", **access),
        return_exceptions=True,
    )
    assert declined.status == "rejected" and isinstance(conflict, RuntimeError)
    edited["guests"] = 3
    start = time.time_ns() // 1_000_000
    offer = await update(edited["guests"], **access)
    assert start + 900_000 <= offer.expires_at <= time.time_ns() // 1_000_000 + 900_000
    assert offer.action_id != first.action_id
    with TestCase().assertRaises(RuntimeError):
        await update(action_id=first.action_id, action="approve", **access)
    assert offer.action_id
    assert offer.changes["guests"] == {"before": 2, "after": 3}
    pending = await update.restore(offer.thread_id, **access)
    assert pending.action_id == offer.action_id
    assert pending == offer and writes == []

    other = memory_storage()

    decision = {"action_id": pending.action_id, "action": "approve"}
    with TestCase().assertRaises(RuntimeError):
        await update(**decision, context=context, storage=other)
    with TestCase().assertRaises(RuntimeError):
        await update.restore(offer.thread_id, context=context, storage=other)
    agent = Agent(object(), tools=booking_tools, version="1")
    for invalid in (
        agent.run({"name": "update", "args": {"guests": 4}}, context=context, storage=storage),
        agent.run(decision, context=context, storage=storage),
        agent.run(**decision, reject=pending.action_id, context=context, storage=storage),
        agent.run(action_id=pending.action_id, action="approved", context=context, storage=storage),
        update(approve=pending.action_id, **access),
        update(4, **decision, **access),
        update(**decision, reject=pending.action_id, **access),
        update.restore(offer.thread_id, context=context, storage=None),
        update(**decision, context=context),
    ):
        try:
            await invalid
        except (TypeError, ValueError):
            pass
        else:
            raise AssertionError("Invalid approval request")
    assert not writes
    attempts = await asyncio.gather(update(**decision, **access), update(**decision, **access), return_exceptions=True)
    assert sum(isinstance(r, AgentError) and r.reason == "thread_conflict" for r in attempts) == 1
    assert sum(getattr(r, "status", None) == "executed" for r in attempts) == 1
    assert (await update(**decision, **access)).action_id == offer.action_id
    assert (await update.restore(offer.thread_id, **access)).action_id == offer.action_id

    def replacement():
        @tool(id="booking.other", preview=lambda **kw: {})
        def update(guests: int, *, context) -> int:
            raise AssertionError("Wrong tool")

        return update

    other_action = replacement()
    with TestCase().assertRaises(RuntimeError):
        await other_action.restore(offer.thread_id, **access)
    with TestCase().assertRaises(RuntimeError):
        await other_action(**decision, **access)
    assert writes == [3]

    def save(guests, revision, key):
        assert revision == "1" and key == "form-42"
        writes.append(guests)
        return {"status": "completed", "text": "Saved"}

    context.approval = SimpleNamespace(revision="1", action_id="form-42")
    context.change = save
    assert (await update(4, context=context, preview=False))["text"] == "Saved"
    assert writes == [3, 4]

    receipt = {"status": "version_conflict", "private": "hidden"}

    @tool(id="booking.change", preview=lambda **kw: {"summary": "Change?", "changes": {"guests": 4}, "revision": "1"})
    async def record(*, context=None) -> dict[str, str]:
        if context:
            raise VersionConflictError("hidden")
        return receipt

    assert await record(preview=False) == receipt
    with TestCase().assertRaisesRegex(VersionConflictError, "hidden"):
        await record(context=True, preview=False)
    for stale, status in [(False, "executed"), (True, "not_executed")]:
        storage = memory_storage()
        offer = await record(context=stale, storage=storage)
        result = await record(action_id=offer.action_id, action="approve", context=stale, storage=storage)
        assert result.status == status
        assert "hidden" not in repr((result, await storage.load(offer.thread_id)))

    def validate_saved(value):
        raise VersionConflictError("output validation")

    @tool(id="booking.save", preview=lambda **kw: {"summary": "Save?", "changes": {"guests": 4}, "revision": "1"})
    def save_booking() -> Annotated[str, AfterValidator(validate_saved)]:
        return "Saved"

    offer = await save_booking(storage=storage)
    with TestCase().assertRaisesRegex(VersionConflictError, "output validation"):
        await save_booking(action_id=offer.action_id, action="approve", storage=storage)
    assert (await save_booking.restore(offer.thread_id, storage=storage)).status == "outcome_unknown"


asyncio.run(edit_draft())


async def receipt_fields():
    class Receipt(BaseModel):
        status: str = "completed"
        message: str = Field(default="Saved", serialization_alias="text")
        extra: bytes = b"\xff"

    class Ambiguous(Receipt):
        extra: str = Field(default="STAFF ONLY", serialization_alias="text")

    @dataclass
    class DataclassReceipt:
        status: str = "completed"
        message: Annotated[str, Field(serialization_alias="text")] = "Saved"
        extra: bytes = b"\xff"

    @dataclass
    class ConflictingReceipt(DataclassReceipt):
        text: str = "STAFF ONLY"

    class TypedReceipt(TypedDict):
        status: str
        message: Annotated[str, Field(serialization_alias="text")]
        extra: bytes

    class ConflictingDict(TypedReceipt):
        text: str

    for kind, result, expected in (
        (Ambiguous, Ambiguous(), "Action completed."),
        (ConflictingReceipt, ConflictingReceipt(), "Action completed."),
        (ConflictingDict, vars(ConflictingReceipt()), "Action completed."),
        (DataclassReceipt, DataclassReceipt(), "Saved"),
        (TypedReceipt, vars(DataclassReceipt()), "Saved"),
        (Receipt, Receipt(), "Saved"),
        (dict[str, Any], {"status": "completed", "text": "Saved", "extra": b"\xff"}, "Saved"),
    ):
        writes = []

        @tool(id="booking.update", preview=lambda **kw: {"summary": "Save?", "changes": {"guests": 4}, "revision": "1"})
        def update() -> kind:
            writes.append(4)
            return result

        storage = memory_storage()
        offer = await update(storage=storage)
        receipt = await update(action_id=offer.action_id, action="approve", storage=storage)
        assert receipt.status == "executed" and receipt.output == expected
        assert (await update.restore(offer.thread_id, storage=storage)).output == expected
        assert "STAFF ONLY" not in repr(await storage.load(offer.thread_id))
        assert writes == [4]


asyncio.run(receipt_fields())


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
        """Update guest count."""
        raise AssertionError("Executed without a revision")

    ctx.allowed = True
    try:
        await required(4, context=ctx, preview=False)
    except TypeError as error:
        assert "approval" in str(error)
    else:
        raise AssertionError("Required revision ignored")
    try:
        Agent(object(), tools=[required], version="1")
    except TypeError as error:
        assert "action_id" in str(error) and "context" not in str(error)
    else:
        raise AssertionError("Incomplete managed action registered")

    @tool(id="invalid.default", preview=quote)
    def invalid(guests: int = "4") -> int:
        writes.append(guests)
        return 4

    try:
        await invalid(preview=False)
    except ValueError:
        pass
    assert not writes

    ctx.allowed = True
    for unknown in ({"hash": None}, {"typo": 1}):
        try:
            await change(4, context=ctx, preview=False, **unknown)
        except TypeError as error:
            assert "unexpected keyword" in str(error)
        else:
            raise AssertionError("Unexpected option accepted")
    for value, allowed, error in [(99, True, ValueError), ("4", True, ValueError), (4, False, PermissionError)]:
        ctx.allowed = allowed
        try:
            await change(value, context=ctx, preview=False)
        except error:
            pass
        else:
            raise AssertionError("Invalid write")
    assert not writes
    ctx.allowed = True
    assert await change(4, context=ctx, preview=False) == 4
    assert not previews and writes == [4]
    try:
        await change(0, context=ctx, preview=False)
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
    store = memory_storage()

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
        await reserve(Party(guests=3), context=ctx, preview=False)
    except TypeError as error:
        assert "approval" in str(error)
    else:
        raise AssertionError("Missing approved revision and action ID")

    def dated_preview(day, cost, *, context):
        assert day == date(2026, 12, 23) and cost == Decimal("1.25")
        return {"revision": day.isoformat(), "summary": "Pay?", "changes": {"cost": str(cost)}}

    @tool(id="booking.pay", preview=dated_preview)
    def pay(
        day: Annotated[str, AfterValidator(date.fromisoformat)],
        cost: Annotated[str, AfterValidator(Decimal)],
        *,
        context,
        revision,
        action_id,
    ) -> int:
        assert day.isoformat() == revision and cost == Decimal("1.25")
        return 1

    try:
        guard = SimpleNamespace(load=store.load, save=Mock(side_effect=AssertionError))
        await invalid(3, context=ctx, storage=guard)
    except TypeError as error:
        assert "JSON input" in str(error)
    else:
        raise AssertionError("Opaque input accepted")
    offer = await reserve({"guests": 3}, context=ctx, storage=store)
    assert offer.changes["guests"] == 3
    result = await reserve(action_id=offer.action_id, action="approve", context=ctx, storage=store)
    assert result.status == "executed"
    pending = await pay("2026-12-23", "1.25", context=ctx, storage=store)
    assert (await pay(action_id=pending.action_id, action="approve", context=ctx, storage=store)).status == "executed"

    try:
        await reserve(Party(guests=3), context=ctx, storage=store)
    except TypeError as error:
        assert "JSON input" in str(error)
    else:
        raise AssertionError("Already validated model reinterpreted as raw input")
    offer = await reserve({"guests": 3}, context=ctx, storage=store)
    assert offer.status == "pending"
    done = await reserve(action_id=offer.action_id, action="approve", context=ctx, storage=store)
    assert done.status == "executed"

    def quote(value, *, context):
        return {"revision": "1", "summary": "Pay?", "changes": {"price": value}}

    @tool(id="price", preview=quote)
    def charge(
        value: Annotated[
            int, Field(validation_alias="units", serialization_alias="other"), AfterValidator(lambda n: n * 100)
        ],
        *,
        context,
    ) -> int:
        context.total = value
        return value

    price = await charge(2, context=ctx, storage=store)
    assert price.changes == {"price": 200}
    assert (await charge.restore(price.thread_id, context=ctx, storage=store)).action_id == price.action_id
    await charge(action_id=price.action_id, action="approve", context=ctx, storage=store)
    assert ctx.total == 200

    conversions = []

    def convert(value):
        conversions.append(value)
        return value * 100

    @tool(id="payment", preview=quote)
    def pay_units(value: Annotated[int, Field(strict=False), AfterValidator(convert)]) -> int:
        """Charge the price."""
        assert value == 200
        return value

    assert await pay_units("2", preview=False) == 200
    pending = await pay_units("2", storage=store)
    assert pending.changes == {"price": 200}
    receipt = await pay_units(action_id=pending.action_id, action="approve", storage=store)
    assert receipt.status == "executed" and conversions == [2, 2, 2]
    model = SimpleNamespace(generate=Mock(return_value={"calls": [{"name": "pay_units", "args": {"value": "2"}}]}))
    with TestCase().assertRaises(AgentError):
        await Agent(model, tools=[pay_units], version="1", limits={"max_steps": 1}).run("Pay", storage=store)
    assert conversions == [2, 2, 2]

    def unexpected_preview(**kwargs):
        raise AssertionError("Unexpected preview")

    @tool(id="quick", preview=unexpected_preview)
    def quick(guests: int, *, context) -> int:
        return guests

    assert await quick(4, context=ctx, preview=False) == 4


asyncio.run(managed_input())


async def dated_booking():
    class Booking(BaseModel):
        guests: int = Field(default=2, alias="guestCount")
        day: date = Field(strict=True)

    def preview(booking, *, context):
        return {"revision": "1", "summary": "Reserve?", "changes": booking.model_dump(mode="json")}

    writes = []

    @tool(id="booking.reserve", preview=preview)
    def book(booking: Booking) -> int:
        assert booking.model_extra is None and booking.model_fields_set == {"guests", "day"}
        writes.append((booking.guests, booking.day))
        return booking.guests

    store = memory_storage()
    for data in ({"guestCount": 3}, {"guests": 3}, {"guestCount": 3, "guests": 4}):
        writes.clear()
        offer = await book({**data, "day": "2030-01-01"}, storage=store)
        assert offer.changes == {"guests": 3, "day": "2030-01-01"} and not writes
        resumed = await book.restore(offer.thread_id, storage=store)
        assert resumed == offer
        done = await book(action="approve", action_id=resumed.action_id, storage=store)
        assert done.status == "executed" and writes == [(3, date(2030, 1, 1))]


asyncio.run(dated_booking())


async def nested_alias():
    class Reservation(BaseModel):
        guest_count: int = Field(alias="guestCount", default=2)

    previews, writes = [], []
    storage = memory_storage()

    def preview(booking, *, context):
        previews.append(booking.guest_count)
        return {"revision": "1", "summary": "Update?", "changes": {"guests": booking.guest_count}}

    @tool(id="booking.update", preview=preview)
    def update(booking: Annotated[Reservation, Field(alias="request")]) -> int:
        """Update the guest count."""
        writes.append(booking.guest_count)
        return booking.guest_count

    @tool()
    def count(
        booking: Annotated[Reservation, Field(alias="request")], request: Annotated[int, Field(alias="requestId")] = 0
    ) -> int:
        # The wire name of booking must not bind a second function parameter.
        assert request == 0
        return booking.guest_count

    typo = {"guests": 4}
    for options in ({"storage": storage}, {"preview": False}):
        with TestCase().assertRaises(ValueError):
            await update(typo, **options)

    def generate(question, *, tools, **kwargs):
        assert tools["update"]["inputSchema"]["$defs"]["Reservation"]["additionalProperties"] is False
        return {"calls": [{"name": "update", "args": {"request": typo}}]}

    agent = Agent(SimpleNamespace(generate=generate), tools=[update], version="1", limits={"max_steps": 1})
    for show in (True, False):
        with TestCase().assertRaises(AgentError) as error:
            await agent.run("Change to four guests", storage=storage, preview=show)
        assert error.exception.reason == "max_steps"
    assert not previews and not writes

    for data, expected in (
        ({"guestCount": 4}, 4),
        ({"guest_count": 5}, 5),
        ({"guest_count": 5, "guestCount": 4}, 4),  # Pydantic gives the alias precedence.
        ({}, 2),
    ):
        writes.clear()
        assert count(data) == expected
        offer = await update(booking=data, storage=storage)
        assert offer.changes == {"guests": expected} and not writes
        await update(action="approve", action_id=offer.action_id, storage=storage)
        assert await update(booking=data, preview=False) == expected
        assert writes == [expected, expected]

    class CheckedReservation(Reservation):
        @model_validator(mode="before")
        @classmethod
        def check_count(cls, data):
            if "guestCount" in data and "guest_count" in data:
                raise ValueError("Conflicting quantities")
            return data

    @tool(id="booking.update", preview=preview)
    def checked(booking: CheckedReservation) -> int:
        writes.append(booking.guest_count)
        return booking.guest_count

    previews.clear()
    writes.clear()
    for options in ({"storage": storage}, {"preview": False}):
        with TestCase().assertRaisesRegex(ValueError, "Conflicting quantities"):
            await checked({"guest_count": 3, "guestCount": 4}, **options)
    assert not previews and not writes

    # Explicit restrictions on nested fields also apply to direct Python calls.
    for by_alias in (False, True):

        class Guests(BaseModel):
            model_config = ConfigDict(
                validate_by_alias=by_alias,
                validate_by_name=not by_alias,
                str_strip_whitespace=True,
                str_to_upper=by_alias,
            )
            guest_count: int = Field(alias="guestCount", default=2)
            room_count: int = Field(alias="roomCount", default=1)

        @tool(id="booking.update", preview=preview)
        def change(booking: Guests) -> int:
            writes.append(booking.guest_count)
            return booking.guest_count

        writes.clear()
        allowed, ignored = ("guestCount", "guest_count") if by_alias else ("guest_count", "guestCount")
        data = {allowed: 3, ignored: 1}
        offer = await change(data, storage=storage)
        assert offer.changes == {"guests": 3} and not writes
        await change(action="approve", action_id=offer.action_id, storage=storage)
        assert await change(data, preview=False) == 3
        ignored_room = "room_count" if by_alias else "roomCount"
        for options in ({"storage": storage}, {"preview": False}):
            for invalid in (
                {ignored: 1},
                {**data, ignored_room: 2},
                {**data, "unknown": 2},
                {allowed: 3, f" {ignored} ": 1},
            ):
                with TestCase().assertRaises(ValueError):
                    await change(invalid, **options)
        assert writes == [3, 3]

    class Party(BaseModel):
        adults: int = Field(alias="guests", default=1)
        guests: int = Field(alias="guestCount", default=2)
        rooms: int = Field(validation_alias=AliasPath("stay", "rooms"), default=1)

    class Unaliased(Party):
        guests: int = 2

    class AliasOnly(Unaliased):
        model_config = ConfigDict(validate_by_name=False)

    class Alternate(Party):
        adults: int = Field(validation_alias=AliasChoices("guests", "adultsCount"), default=1)

    class SinglePath(Party):
        adults: int = Field(validation_alias=AliasPath("guests"), default=1)

    def changes(party, *, context):
        return {"revision": "1", "summary": "Change party", "changes": party.model_dump()}

    for kind in (Party, Unaliased, Alternate, SinglePath, AliasOnly):

        @tool(id="booking.resize", preview=changes)
        def resize(party: kind) -> int:
            writes.append((party.adults, party.guests, party.rooms))
            return party.guests

        examples = [] if kind is AliasOnly else [{"adults": 3, "guests": 5, "rooms": 4}]
        if not issubclass(kind, Unaliased):
            examples.append({"guests": 3, "guestCount": 5, "stay": {"rooms": 4}})
        for data in examples:
            writes.clear()
            offer = await resize(data, storage=storage)
            assert offer.changes == {"adults": 3, "guests": 5, "rooms": 4} and not writes
            await resize(action="approve", action_id=offer.action_id, storage=storage)
            await resize(data, preview=False)
            assert writes == [(3, 5, 4), (3, 5, 4)]
        writes.clear()
        for options in ({"storage": storage}, {"preview": False}):
            with TestCase().assertRaises(ValueError):
                await resize({"guests": 3}, **options)
        with TestCase().assertRaises(ValueError):
            await resize(MappingProxyType({"guests": 3}), preview=False)
        assert not writes


asyncio.run(nested_alias())


def nested_extras():
    class Party(BaseModel):
        guests: int = 2

    class Flexible(Party, extra="allow"):
        pass

    class Partial(Party, extra="ignore"):
        pass

    @tool()
    def count(parties: list[Party], flexible: Flexible, partial: Partial) -> Party:
        assert flexible.model_extra == {"rooms": 3} and partial.model_extra is None
        return {"guests": sum(p.guests for p in parties), "private": "hidden"}

    extra = {"rooms": 3}
    with TestCase().assertRaises(ValueError):
        count([{"guestCount": 4}], extra, extra)
    assert count([{}, {"guests": 4}], extra, extra).model_dump() == {"guests": 6}
    assert Party.model_validate(extra).guests == 2


nested_extras()


async def preserve_bookings():
    class Booking(BaseModel):
        guests: Literal[1, 3, 4]

        def __init__(self, **data):
            super().__init__(**data)

    writes = []

    def preview(bookings, *, context):
        return {"revision": "1", "summary": "Replace?", "changes": {"guests": [b.guests for b in bookings]}}

    @tool(id="booking.replace", preview=preview)
    def replace(bookings: list[OnErrorOmit[Booking]]) -> str:
        """Replace the bookings."""
        writes.append([b.guests for b in bookings])
        return "Done"

    # The extra note is harmless. True must not turn into a booking for one.
    data = [{"guests": 4, "note": "outside"}, {"guests": True}, {"guests": 3}]
    storage = memory_storage()
    offer = await replace(data, storage=storage)
    assert offer.changes == {"guests": [4, 3]} and not writes
    await replace(action="approve", action_id=offer.action_id, storage=storage)
    model = SimpleNamespace(generate=Mock(return_value={"calls": [{"name": "replace", "args": {"bookings": data}}]}))
    await Agent(model, tools=[replace], version="1").run("Replace bookings", storage=storage, preview=False)
    assert writes == [[4, 3], [4, 3]]

    # Sharing the definition must not relax validation for ordinary inputs.
    @tool()
    def count(first: Booking, others: list[OnErrorOmit[Booking]]) -> int:
        return first.guests + sum(b.guests for b in others)

    assert count({"guests": 1}, data) == 8
    with TestCase().assertRaises(ValueError):
        count(data[0], data)


asyncio.run(preserve_bookings())


async def custom_init():
    constructed, previews, writes = [], [], []

    class Party(BaseModel):
        guests: int = 2

    class Booking(Party):
        other_parties: list[Party] = Field(default_factory=list)

        def __init__(self, **data):
            super().__init__(**data)
            constructed.append(self)

    def preview(booking, *, context):
        previews.append(booking)
        return {"revision": "1", "summary": "Reserve?", "changes": booking.model_dump()}

    @tool(id="booking.reserve", preview=preview)
    def reserve(booking: Booking) -> int:
        """Reserve seats."""
        writes.append(booking)
        return booking.guests + sum(p.guests for p in booking.other_parties)

    store = memory_storage()
    for typo in ({"guestCount": 4}, {"other_parties": [{"guestCount": 4}]}):
        for options in ({"storage": store}, {"preview": False}):
            with TestCase().assertRaises(ValueError):
                await reserve(typo, **options)
        model = SimpleNamespace(generate=Mock(return_value={"calls": [{"name": "reserve", "args": {"booking": typo}}]}))
        with TestCase().assertRaises(AgentError):
            await Agent(model, tools=[reserve], version="1", limits={"max_steps": 1}).run("Reserve", storage=store)
    assert not previews and not writes

    constructed.clear()
    data = {"guests": 4, "other_parties": [{}]}
    assert await reserve(data, preview=False) == 6
    assert constructed == writes and len(writes) == 1 and type(writes[0]) is Booking
    offer = await reserve(data, storage=store)
    assert offer.changes == {"guests": 4, "other_parties": [{"guests": 2}]}
    assert len(constructed) == 2 and len(previews) == 1
    assert Booking(guestCount=4).guests == 2


asyncio.run(custom_init())


async def decimal_deposit():
    seen = []

    def quote(amount, *, context):
        seen.append(amount)
        return {"revision": "1", "summary": "Deposit?", "changes": {"amount": str(amount)}}

    @tool(id="booking.deposit", preview=quote)
    def deposit(amount: Decimal) -> str:
        """Record a deposit."""
        seen.append(amount)
        return "Recorded"

    # Preparsed arguments can reach the tool without a raw model JSON string.
    model = SimpleNamespace(
        generate=Mock(return_value={"calls": [{"name": "deposit", "args": {"amount": 70368744177664.12}}]})
    )
    agent = Agent(model, tools=[deposit], version="1", limits={"max_steps": 1})
    store = memory_storage()
    for preview in (True, False):
        with TestCase().assertRaises(AgentError) as error:
            await agent.run("Record my deposit", storage=store, preview=preview)
        assert error.exception.reason == "max_steps"
    assert not seen
    offer = await deposit("70368744177664.12", storage=store)
    assert offer.changes == {"amount": "70368744177664.12"}


asyncio.run(decimal_deposit())


async def typed_booking():
    storage = memory_storage()
    booking_id = UUID("851ca2aa-1f5b-40ad-8247-a2aed48cafbf")
    writes = []

    def preview(booking, quantities, seats, *, context):
        assert booking == booking_id and quantities == {1: 2, 2: 1} and seats == {1, 2}
        changes = {"seats": list(quantities), "count": quantities.pop(1)}
        seats.clear()
        return {"revision": "1", "summary": "Reserve?", "changes": changes}

    @tool(id="reserve", preview=preview)
    def reserve(booking: UUID, quantities: dict[int, int], seats: set[int | bool]) -> str:
        """Reserve seats."""
        writes.append((booking, quantities, seats))
        return "Booked"

    args = {"booking": str(booking_id), "quantities": {"2": 1, "1": 2}}
    model = SimpleNamespace(generate=Mock(return_value={"calls": [{"name": "reserve", "args": args}]}))
    agent = Agent(model, tools=[reserve], version="1", limits={"max_steps": 1})
    for seats in ([True, 1, 2], [1, True, 2]):
        args["seats"] = seats
        for show in (True, False):
            with TestCase().assertRaises(AgentError):
                await agent.run("Reserve seats", storage=storage, preview=show)
    args["seats"] = [1, 1, 2]
    offer = await agent.run("Reserve seats", storage=storage)
    assert offer.changes == {"seats": [1, 2], "count": 2} and not writes
    result = await agent.run(action="approve", action_id=offer.action_id, storage=storage)
    assert result.status == "executed" and writes == [(booking_id, {1: 2, 2: 1}, {1, 2})]


asyncio.run(typed_booking())


async def numeric_keys():
    writes = []

    @tool(id="stock.update", preview=Mock(side_effect=AssertionError))
    def change(quantities: dict[Literal[1, 2], int]) -> int:
        writes.append(quantities)
        return len(quantities)

    with TestCase().assertRaises(ValueError):
        await change({True: 7}, preview=False)
    assert await change({1: 7}, preview=False) == 1
    assert writes == [{1: 7}]


asyncio.run(numeric_keys())


class Amount(BaseModel):
    price: Decimal = Field(serialization_alias="totalJPY")


@tool()
def price(guests: Annotated[int, Field(validation_alias="partySize")]) -> Amount:
    """Get the total price."""
    return Amount(price=Decimal(guests * 5000))


class PriceModel:
    def generate(self, question, *, history, **kwargs):
        if not history:
            return {"calls": [{"name": "price", "args": {"partySize": 2}}]}
        entry = history[-1] if "call" in history[-1] else history[0]["previousReads"][0]
        assert entry["result"] == {"totalJPY": "10000"}
        return {"text": "10000"}


async def price_history():
    storage = memory_storage()
    agent = Agent(PriceModel(), tools=[price])
    result = await agent.run("Price for two?", storage=storage)
    assert result.output == "10000"
    assert (await agent.run("What was the total?", storage=storage, thread_id=result.thread_id)).output == "10000"


asyncio.run(price_history())


logger = logging.getLogger("agent_inside.tools")
handler = logging.Handler()
handler.emit = Mock()
logger.addHandler(handler)
logger.setLevel(logging.DEBUG)
try:
    assert price(guests=2).price == Decimal("10000")
    handler.emit.assert_called_once()
    entry = handler.emit.call_args.args[0].agent_inside
    assert entry["event"] == "read" and entry["tool"] == "price" and "10000" not in str(entry)
finally:
    logger.removeHandler(handler)
    logger.setLevel(logging.NOTSET)


@tool()
def undocumented() -> int:
    return 1


assert undocumented() == 1
for missing in (None, "   "):
    undocumented.__doc__ = missing
    with TestCase().assertRaisesRegex(ValueError, "docstring"):
        Agent(object(), tools=[undocumented])

with TestCase().assertRaisesRegex(TypeError, "alias"):

    @tool(id="invalid.alias", preview=lambda **kw: {})
    def ambiguous_alias(units: Annotated[int, Field(validation_alias=AliasChoices("units", "count"))]) -> int:
        return units


with TestCase().assertRaisesRegex(TypeError, "alias"):

    @tool(id="duplicate.alias", preview=lambda **kw: {})
    def duplicate_alias(units: Annotated[int, Field(alias="count")], count: int) -> int:
        return units + count
