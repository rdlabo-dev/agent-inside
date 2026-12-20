"""Exercise the published Python guide snippets against the installed wheel."""

import re
import sys
import unittest
from pathlib import Path
from types import ModuleType, SimpleNamespace
from unittest.mock import Mock, patch

import httpx2
from agent_inside import Agent
from mcp import Client, MCPError
from mcp.client.streamable_http import streamable_http_client
from starlette.applications import Starlette
from starlette.routing import Route
from test_journeys import Model
from thread_store import memory_store


def example(page, heading, *, directory="docs/python", **bindings):
    path = Path(__file__).resolve().parents[3] / directory / f"{page}.md"
    section = path.read_text(encoding="utf-8").split(f"## {heading}\n", 1)[1].split("\n## ", 1)[0]
    source = re.search(r"^```python\n(.*?)^```", section, re.M | re.S)[1]
    module = ModuleType(page)
    vars(module).update(bindings)
    exec(compile(source, str(path), "exec"), vars(module))
    return module


class Guides(unittest.IsolatedAsyncioTestCase):
    async def test_readme_shares_access_between_chat_and_mcp(self):
        model = Model({"text": "allowed"}, {"text": "denied"})
        demo = example("README", "Python", directory=".", model=model)
        venue = Mock()
        venue.find_tables.return_value = ["7 pm", "8 pm"]
        user = SimpleNamespace(venue=venue, can_view_tables=True)

        async def authenticated(scope, receive, send):
            scope.setdefault("state", {})["user"] = user
            await demo.app(scope, receive, send)

        async with (
            demo.app.router.lifespan_context(demo.app),
            httpx2.AsyncClient(transport=httpx2.ASGITransport(app=authenticated)) as http,
            Client(streamable_http_client("https://booking.example.com/mcp", http_client=http)) as client,
        ):
            await demo.ask("A table for four?", user)
            self.assertIn("tables", model.requests[-1]["tools"])
            self.assertEqual([t.name for t in (await client.list_tools()).tools], ["tables"])
            reply = await client.call_tool("tables", {"guests": 4})
            self.assertEqual(reply.structured_content, ["7 pm", "8 pm"])

            user.can_view_tables = False
            await demo.ask("A table for four?", user)
            self.assertNotIn("tables", model.requests[-1]["tools"])
            self.assertFalse((await client.list_tools()).tools)
            with self.assertRaises(MCPError):
                await client.call_tool("tables", {"guests": 4})
            venue.find_tables.assert_called_once_with(4)

    async def test_same_lookup_in_chat_and_mcp(self):
        first = example("README", "Ask about a table")
        with patch.dict(sys.modules, first=first):
            app = example("mcp", "Share a lookup").app
        model = Model(
            {"calls": [{"name": "tables", "args": {"guests": 4}}]},
            {"text": "four"},
            {"calls": [{"name": "tables", "args": {"guests": 6}}]},
            {"text": "six"},
        )
        thread = Agent(model, tools=first.tools).thread()
        async with (
            app.router.lifespan_context(app),
            httpx2.AsyncClient(transport=httpx2.ASGITransport(app=app)) as http,
        ):
            async with Client(streamable_http_client("https://booking.example.com/mcp", http_client=http)) as client:
                for guests, question, times in [
                    (4, "A table for four tonight?", ["7 pm", "8 pm"]),
                    (6, "For six?", ["8 pm"]),
                ]:
                    self.assertEqual(first.tables(guests), times)
                    await thread.run(question)
                    self.assertEqual(model.requests[-1]["history"][-1]["results"], [times])
                    reply = await client.call_tool("tables", {"guests": guests})
                    self.assertEqual(reply.structured_content, times)

    async def test_table_http_handlers(self):
        first = example("README", "Ask about a table")
        model = Model({"text": "one"}, {"text": "four"}, {"text": "six"})
        with patch.dict(sys.modules, first=first):
            once = example("http", "Ask once", model=model)
        follow = example("http", "Continue a chat", agent=once.agent)
        session = SimpleNamespace(thread_id=None)

        async def chat(request):
            request.state.session = session
            return await follow.chat(request)

        app = Starlette(routes=[Route("/once", once.chat, methods=["POST"]), Route("/chat", chat, methods=["POST"])])
        async with httpx2.AsyncClient(transport=httpx2.ASGITransport(app=app), base_url="https://test") as client:
            question = {"message": "A table for four tonight?"}
            reply = await client.post("/once", json=question)
            self.assertIsNone(reply.json()["meta"]["threadId"])
            opened = await client.post("/chat", json=question)
            thread_id = opened.json()["meta"]["threadId"]
            self.assertTrue(thread_id)
            resumed = await client.post("/chat", json={"message": "For six?"})
            self.assertEqual(resumed.json()["meta"]["threadId"], thread_id)
            self.assertEqual(model.requests[-1]["history"], [{"user": question["message"], "assistant": "four"}])

    async def test_quote_and_approve_over_http(self):
        tools = example("tools", "Preview a change").booking_tools
        current = SimpleNamespace(guests=2, total_jpy=11500)
        booking = Mock()
        booking.quote.side_effect = lambda guests: SimpleNamespace(
            revision="v1", current=current, date="2026-12-19", total_jpy=3500 + 4000 * guests
        )
        booking.commit.return_value = "Saved"
        ctx = SimpleNamespace(
            booking=booking,
            operation_id="op",
            can_edit=True,
            venue_id="restaurant",
            booking_id="A",
            membership_revision="member-1",
        )
        quote = Model({"calls": [{"name": "preview_update", "args": {"guests": 4}}]}, {"text": "quote"})
        result = await Agent(quote, tools=tools).run("What would four cost?", context=ctx)
        self.assertIsNone(result.interrupt)
        preview = quote.requests[-1]["history"][-1]["results"][0]
        self.assertEqual(preview["changes"]["totalJPY"], {"before": 11500, "after": 19500})
        self.assertNotIn("revision", preview)

        session = SimpleNamespace(tenant_id="tenant", user_id="user", thread_id=None)
        model = Model({"calls": [{"name": "update", "args": {"guests": 3}}]})
        store = memory_store()
        agent = Agent(model, tools=tools).threads(store, version="booking-v1")
        handler = example("http", "Share one agent", agent=agent).chat

        async def chat(request):
            request.state.session = session
            request.state.booking = ctx
            return await handler(request)

        app = Starlette(routes=[Route("/chat", chat, methods=["POST"])])
        async with httpx2.AsyncClient(transport=httpx2.ASGITransport(app=app), base_url="https://test") as client:
            response = await client.post("/chat", json={"message": "Change my booking to three"})
            pending = response.json()["meta"]["interrupt"]
            self.assertEqual(pending["changes"]["totalJPY"], {"before": 11500, "after": 15500})
            scope = ["tenant", "user", "restaurant", "A", "member-1"]
            self.assertIn((tuple(scope), session.thread_id, "op"), store.journals)
            thread = agent.thread(id=session.thread_id, scope=scope)
            recovered = await thread.recover(ctx.operation_id, context=ctx)
            self.assertEqual(recovered.interrupt.id, pending["interruptId"])
            booking.commit.assert_not_called()
            decision = {"interruptId": pending["interruptId"], "approved": True}
            for field in ("venue_id", "booking_id", "membership_revision"):
                original = getattr(ctx, field)
                setattr(ctx, field, "changed")
                denied = await client.post("/chat", json=decision)
                self.assertEqual(denied.status_code, 404)
                self.assertIsNone(session.thread_id)
                booking.commit.assert_not_called()
                setattr(ctx, field, original)
                session.thread_id = thread.id
            for _ in range(2):
                reply = await client.post("/chat", json=decision)
                self.assertEqual(reply.json()["data"]["finishReason"], "completed")
            booking.commit.assert_called_once_with(3, "v1", "op")
