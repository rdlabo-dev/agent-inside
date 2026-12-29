import asyncio
import json
from contextlib import asynccontextmanager

import httpx2
from agent_inside import memory_storage
from agent_inside.mcp import create_mcp_server
from mcp import Client
from mcp.client.streamable_http import streamable_http_client
from tables import Booking, tables, update_booking


class MCPSession:
    """A single local MCP call and its host's booking review."""

    def __init__(self):
        self.booking = Booking()
        self.access = dict(context=self.booking, storage=memory_storage(), version="1")
        self.args = {"guests": 4}
        self.calls = 0
        self.request = self.pending = self.response = None

    async def approve(self, *, offer, context):
        self.offer.set_result(offer)
        return await self.decision

    @asynccontextmanager
    async def client(self):
        app = create_mcp_server(
            "restaurant",
            version=self.access["version"],
            tools=[tables, update_booking],
            context=lambda _: self.booking,
            storage=lambda _: self.access["storage"],
            approve=self.approve,
            allowed_hosts=["playground.invalid"],
        )

        async def observe(request):
            if request.headers.get("mcp-method") == "tools/call":
                self.calls += 1

        # Both ends run in this worker. No socket or external server is involved.
        async with (
            app.router.lifespan_context(app),
            httpx2.AsyncClient(transport=httpx2.ASGITransport(app=app), event_hooks={"request": [observe]}) as http,
            Client(
                streamable_http_client("https://playground.invalid/mcp", http_client=http), mode="2026-07-28"
            ) as client,
        ):
            yield client

    async def definitions(self):
        async with self.client() as client:
            listing = await client.list_tools()
            return json.dumps(
                [tool.model_dump(mode="json", by_alias=True, exclude_none=True) for tool in listing.tools]
            )

    async def call(self):
        async with self.client() as client:
            return await client.call_tool(update_booking.__name__, self.args)

    def snapshot(self, status):
        result = dict(
            name=update_booking.__name__,
            tool=update_booking.id,
            args=self.args,
            status=status,
            saved=self.booking.saved,
            writes=len(self.booking.receipts),
            calls=self.calls,
        )
        if self.pending:
            result.update(actionId=self.pending.action_id, changes=self.pending.changes)
        if self.response:
            result["response"] = self.response.model_dump(mode="json", by_alias=True, exclude_none=True)
        return json.dumps(result)

    async def start(self):
        if self.request:
            raise ValueError("Already started")
        loop = asyncio.get_running_loop()
        self.offer = loop.create_future()
        self.decision = loop.create_future()
        self.request = asyncio.create_task(self.call())
        await asyncio.wait((self.offer, self.request), return_when=asyncio.FIRST_COMPLETED)
        if self.request.done():
            await self.request
            raise RuntimeError("Missing approval")
        self.pending = self.offer.result()
        return self.snapshot(self.pending.status)

    async def decide(self, action_id, approved):
        if not self.pending or self.pending.action_id != action_id or not isinstance(approved, bool):
            raise ValueError("Invalid decision")
        thread_id = self.pending.thread_id
        self.pending = None
        if self.response:
            # The MCP call is over. Only the host can decide the revised offer.
            result = await update_booking(
                action_id=action_id, action="approve" if approved else "reject", **self.access
            )
            if result.status != ("executed" if approved else "rejected"):
                raise RuntimeError("Check the original booking")
            return self.snapshot(result.status)

        if approved:
            self.booking.change_price()
        self.decision.set_result(approved)
        self.response = await self.request
        if not approved and (self.response.structured_content or {}).get("status") == "declined":
            return self.snapshot("rejected")
        if not approved or not self.response.is_error:
            raise RuntimeError("Unexpected MCP result")
        revised = await update_booking.restore(thread_id, **self.access)
        if revised is None or revised.status != "pending" or revised.action_id == action_id:
            raise RuntimeError("Missing revised offer")
        self.pending = revised
        return self.snapshot(revised.status)

    async def close(self):
        self.pending = None
        if self.request and not self.request.done():
            self.request.cancel()
            await asyncio.gather(self.request, return_exceptions=True)
