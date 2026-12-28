import asyncio
import json
import logging
from datetime import date
from types import SimpleNamespace
from typing import Annotated
from unittest import TestCase

import httpx2
from agent_inside import VersionConflictError, memory_storage, tool
from agent_inside.mcp import create_mcp_server
from booking import booking_tools, update
from mcp import Client
from mcp.client.streamable_http import streamable_http_client
from mcp.server.auth.provider import AccessToken
from mcp.server.auth.settings import AuthSettings
from pydantic import AfterValidator, BaseModel, Field

resource = "https://demo.test/api/mcp"
issuer = "https://issuer.test/auth"
metadata = "https://demo.test/.well-known/oauth-protected-resource/api/mcp"


class Verifier:
    async def verify_token(self, token):
        assert token and " " not in token
        return AccessToken(
            token=token,
            client_id="app",
            subject="guest",
            resource=issuer if token == "other" else resource,
            scopes=[] if token == "limited" else ["book"],
            expires_at=1 if token == "expired" else 4000000000,
        )


async def main():
    storage = memory_storage()
    writes = []
    calls = []
    revision = 1
    available = False

    displayed = []

    def change(guests, expected, key):
        assert key == ("app-approval" if mode == "immediate" else displayed[-1])
        assert guests == 4 and expected == str(revision)
        if not available or mode == "stale":
            raise VersionConflictError("secret")
        writes.append(key)
        if mode == "lost":
            raise ValueError("secret")
        return {"status": "completed", "text": "Done"}

    def current():
        if not available:
            raise ValueError("Private booking hold")
        return revision, 2

    guest = SimpleNamespace(can_change=True, current=current, change=change)

    rescheduled = []

    def preview_day(day, *, context):
        return {"revision": "1", "summary": "Change date?", "changes": {"day": day.isoformat()}}

    @tool(id="booking.reschedule", enabled=True, preview=preview_day)
    def reschedule(day: date, *, revision, action_id) -> str:
        """Change the booking date."""
        rescheduled.append((day, revision, action_id))
        return "Done"

    def approve(*, offer, context):
        nonlocal revision
        calls.append(offer)
        if offer.tool_id == "booking.reschedule":
            raise ConnectionError("Disconnected before approval")
        assert offer.status == "pending" and offer.tool_id == "booking.update"
        assert offer.summary and offer.expires_at and offer.action_id and offer.thread_id
        assert not hasattr(offer, "interrupt") and not hasattr(offer, "revision")
        displayed.append(offer.action_id)
        assert context is caller and offer.changes["guests"]["after"] == 4
        if mode == "changed":
            revision += 1
        if mode == "revoked":
            guest.can_change = False
        return mode != "decline"

    other_storage = memory_storage()
    other = SimpleNamespace(can_change=True, current=guest.current)
    caller = guest

    def context(request):
        assert request.user.access_token.subject == "guest"
        return caller

    def scoped_storage(host):
        if host is other:
            return other_storage
        assert host is guest
        return storage

    try:
        create_mcp_server(
            "venue", tools=booking_tools, version="1", storage={}, approve=approve, allowed_hosts=["demo.test"]
        )
    except TypeError as error:
        assert "storage" in str(error)
    else:
        raise AssertionError("Invalid storage accepted at registration")
    options = dict(tools=[*booking_tools, reschedule], storage=scoped_storage, version="1")
    logs = []

    class Capture(logging.Handler):
        def emit(self, record):
            logs.append(record.agent_inside)

    logger = logging.Logger("mcp", logging.DEBUG)
    logger.addHandler(Capture())

    def broken_renderer(result):
        raise RuntimeError("renderer failed")

    app = create_mcp_server(
        "venue",
        tool_options={"update": {"content": broken_renderer}},
        logger=logger,
        **options,
        context=context,
        approve=approve,
        auth=AuthSettings(
            issuer_url=issuer, resource_server_url=resource, validate_token_resource=True, required_scopes=["book"]
        ),
        token_verifier=Verifier(),
    )
    async with app.router.lifespan_context(app), httpx2.AsyncClient(transport=httpx2.ASGITransport(app=app)) as http:
        assert (await http.get(metadata)).json()["resource"] == resource
        for token, status in [
            ("", 401),
            ("other", 401),
            ("limited", 403),
            ("  limited", 403),
            ("wrong token", 401),
            ("expired", 401),
        ]:
            reply = await http.post(resource, headers={"authorization": "Bearer " + token} if token else {}, json={})
            assert reply.status_code == status and metadata in reply.headers["www-authenticate"], reply
        http.headers["authorization"] = "Bearer   valid"
        wrong_host = await http.post(resource, headers={"host": "other.test"}, json={})
        assert wrong_host.status_code == 421
        wrong_origin = await http.post(resource, headers={"origin": "https://other.test"}, json={})
        assert wrong_origin.status_code == 403
        async with Client(streamable_http_client(resource, http_client=http), mode="2026-07-28") as client:
            assert (await client.call_tool("update", {"guests": 4, "approved": True})).is_error
            assert (await client.call_tool("update", {"guests": 4, "preview": False})).is_error
            assert (await client.call_tool("update", {"approve": "fake"})).is_error
            assert not calls
            logs.clear()
            unavailable = await client.call_tool("update", {"guests": 4})
            assert any(e["event"] == "preview" and e.get("failed") for e in logs)
            assert unavailable.is_error and "Private booking hold" not in str((unavailable, logs))
            available = True
            assert not calls and not writes
            # The host resumes an MCP proposal through the same decorated function.
            assert (await client.call_tool("reschedule", {"day": "2026-12-29"})).is_error
            access = dict(storage=storage, context=guest, version="1")
            pending = await reschedule.restore(calls[-1].thread_id, **access)
            assert pending.status == "pending" and pending.changes == {"day": "2026-12-29"} and not rescheduled
            done = await reschedule(action_id=pending.action_id, action="approve", **access)
            assert done.status == "executed" and rescheduled == [(date(2026, 12, 29), "1", pending.action_id)]
            for mode in ("decline", "changed", "revoked", "stale", "approve", "lost"):
                guest.can_change = True
                logs.clear()
                before = len(calls)
                prior_writes = len(writes)
                result = await client.call_tool("update", {"guests": 4})
                assert len(calls) == before + 1
                assert [e["operation"] for e in logs if e["event"] == "turn"] == [
                    "propose",
                    "reject" if mode == "decline" else "approve",
                ]
                assert sum(e["event"] == "execute" for e in logs) == int(mode in ("approve", "stale", "lost"))
                status = {"approve": "completed", "decline": "declined", "stale": "not_executed"}.get(mode)
                assert logs[-1].get("actionStatus") == status
                if mode == "changed":
                    assert logs[-1]["finishReason"] == "pending"
                if mode == "lost":
                    assert logs[-1]["failed"]
                assert "secret" not in str(logs) and displayed[-1] not in str(logs)
                if status:
                    assert json.loads(result.content[0].text) == result.structured_content
                    assert result.structured_content["status"] == status
                else:
                    assert result.is_error and "Do not retry" in result.content[0].text
                    assert ("Review the updated terms" in result.content[0].text) == (mode == "changed")
                assert "secret" not in str(result) and displayed[-1] not in str(result)
                assert "usage" not in str(result)
                assert len(writes) - prior_writes == int(mode in ("approve", "lost"))
                if mode in ("lost", "changed"):
                    with TestCase().assertRaises(RuntimeError):
                        await update.restore(calls[-1].thread_id, version="2", context=guest, storage=storage)
                    restored = await update.restore(calls[-1].thread_id, version="1", context=guest, storage=storage)
                    if mode == "lost":
                        assert restored.status == "outcome_unknown" and restored.action_id == displayed[-1]
                    else:
                        assert restored.status == "pending" and restored.action_id != displayed[-1]
                        displayed.append(restored.action_id)
                        confirmed = await update(
                            action_id=restored.action_id, action="approve", version="1", context=guest, storage=storage
                        )
                        assert confirmed.status == "executed" and writes == [restored.action_id]
            assert len(writes) == 3
            caller = other
            mode = "decline"
            result = await client.call_tool("update", {"guests": 4})
            assert result.structured_content["status"] == "declined"
            assert await other_storage.load(calls[-1].thread_id)
            assert await storage.load(calls[-1].thread_id) is None
            with TestCase().assertRaises(RuntimeError):
                await update.restore(calls[-1].thread_id, version="1", context=guest, storage=storage)

    mode = "immediate"
    guest.approval = SimpleNamespace(revision=str(revision), action_id="app-approval")
    attempts = []

    omitted = object()

    def unexpected_preview(**kwargs):
        raise AssertionError("Unexpected preview")

    @tool(id="booking.reserve", enabled=True, preview=unexpected_preview)
    def reserve(*, action_id=None, revision=omitted) -> str:
        """Reserve seats."""
        attempts.append((action_id, revision))
        raise RuntimeError(f"Lost reply for {action_id}")

    keys = []

    async def save(key, thread, added):
        keys.append(key)
        return await storage.save(key, thread, added)

    tracked = SimpleNamespace(load=storage.load, save=save)
    app = create_mcp_server(
        "venue",
        tools=[*booking_tools, reserve],
        version="1",
        storage=lambda _: tracked,
        preview=False,
        context=lambda _: guest,
        allowed_hosts=["demo.test"],
    )
    async with app.router.lifespan_context(app), httpx2.AsyncClient(transport=httpx2.ASGITransport(app=app)) as http:
        async with Client(
            streamable_http_client("https://demo.test/mcp", http_client=http), mode="2026-07-28"
        ) as client:
            available = False
            blocked = await client.call_tool("update", {"guests": 4})
            assert blocked.structured_content["status"] == "not_executed" and len(writes) == 3
            available = True
            result = await client.call_tool("update", {"guests": 4})
            assert result.structured_content["status"] == "completed"
            assert len(writes) == 4

            keys.clear()
            failed = await client.call_tool("reserve", {})
            assert failed.is_error and len(keys) == 1
            restored = await reserve.restore(keys[0], version="1", storage=tracked)
            assert restored.status == "outcome_unknown" and restored.action_id
            assert attempts == [(restored.action_id, omitted)]
            assert restored.action_id not in str(failed)


asyncio.run(main())


async def check_deposit():
    events = []

    def convert(value):
        events.append("convert")
        return value

    class Booking(BaseModel):
        guests: int = 2
        deposit: Annotated[float, Field(multiple_of=0.01), AfterValidator(convert)]

    def preview(booking, *, context):
        return {"revision": "1", "summary": "Pay?", "changes": {"deposit": booking.deposit}}

    @tool(id="booking.deposit", enabled=True, preview=preview)
    def pay(booking: Booking) -> str:
        """Pay the deposit."""
        events.append(booking.deposit)
        return "Paid"

    def approve(*, offer, context):
        events.append("approve")
        return True

    app = create_mcp_server(
        "venue",
        tools=[pay],
        version="1",
        tool_options={"pay": {"request_input": lambda ctx: events.append("request")}},
        storage=lambda _: memory_storage(),
        approve=approve,
        allowed_hosts=["demo.test"],
    )
    async with app.router.lifespan_context(app), httpx2.AsyncClient(transport=httpx2.ASGITransport(app=app)) as http:
        for mode in ("2026-07-28", "legacy"):
            async with Client(streamable_http_client("https://demo.test/mcp", http_client=http), mode=mode) as client:
                events.clear()
                result = await client.call_tool("pay", {"booking": {"deposit": 19.99}})
                assert not result.is_error and result.structured_content["status"] == "completed"
                # One conversion for the proposal and one for the approval.
                assert events == ["request", "convert", "approve", "convert", 19.99]
                events.clear()
                for invalid in ({"deposit": 19.999}, {"deposit": 19.98, "guestCount": 4}):
                    assert (await client.call_tool("pay", {"booking": invalid})).is_error
                assert not events


asyncio.run(check_deposit())
