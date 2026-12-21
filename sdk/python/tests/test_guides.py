"""Exercise the published Python guide snippets against the installed wheel."""

import json
import re
import subprocess
import sys
import unittest
from contextlib import asynccontextmanager
from pathlib import Path
from textwrap import indent
from types import ModuleType, SimpleNamespace
from unittest.mock import Mock, patch

import httpx2
from agent_inside import Agent, tool
from mcp import Client
from mcp.client.streamable_http import streamable_http_client
from starlette.applications import Starlette
from starlette.routing import Route
from test_journeys import Model
from thread_store import memory_store


def example(page, heading, *, run_with_agent=False):
    path = Path(__file__).resolve().parents[3] / "docs/python" / f"{page}.md"
    section = path.read_text(encoding="utf-8").split(f"## {heading}\n", 1)[1].split("\n## ", 1)[0]
    source = re.search(r"^```python\n(.*?)^```", section, re.M | re.S)[1]
    if run_with_agent:
        source = "async def run(agent):\n" + indent(source, "    ") + "\n    return result"
    module = ModuleType(page)
    exec(compile(source, str(path), "exec"), vars(module))
    return module


CONVERSATION = json.loads(
    (Path(__file__).resolve().parents[3] / "test/fixtures/tool-contract/conversation.json").read_text(encoding="utf-8")
)


class Guides(unittest.IsolatedAsyncioTestCase):
    def test_offline_quickstart(self):
        guide = (Path(__file__).resolve().parents[3] / "docs/python/README.md").read_text(encoding="utf-8")
        lookup, agent = re.findall(r"^```python\n(.*?)^```", guide, re.M | re.S)[:2]
        output = subprocess.check_output([sys.executable, "-I", "-c", lookup + agent], encoding="utf-8")
        self.assertEqual(output.splitlines(), ["5 to 9 pm", "5 to 9 pm"])

    def test_offline_examples_match_shared_guide(self):
        root = Path(__file__).resolve().parents[3]
        guide = (root / "docs/README.md").read_text(encoding="utf-8")
        for heading in ("Compare chat and MCP offline", "Run the booking demo offline"):
            with self.subTest(heading=heading):
                section = guide.split("## " + heading)[1].split("\n## ")[0]
                script = re.search(r"^python -I (examples/python/[\w-]+\.py)$", section, re.M)[1]
                expected = section.split("```text")[1].split("```")[0].strip()
                output = subprocess.check_output(
                    [sys.executable, "-I", "-X", "utf8", script], cwd=root, encoding="utf-8"
                )
                self.assertEqual(output.splitlines(), expected.splitlines())

    async def test_followups_need_only_the_quickstart_agent(self):
        first = example("README", "Ask about a table")
        for page, heading, index in [
            ("context", "Application-owned history", 1),
            ("invocation", "Set limits for one run", 0),
        ]:
            with self.subTest(page=page):
                lookup = CONVERSATION["lookups"][index]
                model = Model(
                    {"calls": [{"name": "tables", "args": {"guests": lookup["guests"]}}]},
                    {"text": " or ".join(lookup["times"])},
                )
                snippet = example(page, heading, run_with_agent=True)
                with patch("builtins.print"):
                    result = await snippet.run(Agent(model, tools=first.tools))
                self.assertEqual(result.finish_reason, "completed")
                self.assertEqual(model.requests[-1]["history"][-1]["results"], [lookup["times"]])
                if page == "context":
                    self.assertEqual(model.requests[0]["history"][0]["user"], CONVERSATION["question"])

    async def test_same_lookup_in_chat_and_mcp(self):
        first = example("README", "Ask about a table")
        first.tools = [tool(enabled=True)(first.tables)]
        with patch.dict(sys.modules, first=first):
            app = example("mcp", "Share a lookup").app
        lookups = CONVERSATION["lookups"]
        steps = []
        for lookup in lookups:
            steps.append({"calls": [{"name": "tables", "args": {"guests": lookup["guests"]}}]})
            steps.append({"text": " or ".join(lookup["times"])})
        model = Model(*steps)
        thread = Agent(model, tools=first.tools).thread()
        async with (
            app.router.lifespan_context(app),
            httpx2.AsyncClient(transport=httpx2.ASGITransport(app=app)) as http,
        ):
            async with Client(streamable_http_client("https://booking.example.com/mcp", http_client=http)) as client:
                questions = (CONVERSATION["question"], CONVERSATION["followUp"])
                for question, lookup in zip(questions, lookups, strict=True):
                    guests, times = lookup["guests"], lookup["times"]
                    self.assertEqual(first.tables(guests), times)
                    turn = await thread.run(question)
                    self.assertEqual(turn.finish_reason, "completed")
                    self.assertEqual(turn.text, " or ".join(times))
                    self.assertEqual(model.requests[-1]["history"][-1]["results"], [times])
                    reply = await client.call_tool("tables", {"guests": guests})
                    self.assertEqual(reply.structured_content, times)

    async def test_table_http_handlers(self):
        first = example("README", "Ask about a table")
        model = Model({"text": "one"}, {"text": "four"}, {"text": "six"})

        @asynccontextmanager
        async def connect():
            yield model

        with patch.dict(sys.modules, first=first), patch.object(first, "connect", connect):
            once = example("http", "Ask once")
        follow = example("http", "Continue a chat")
        session = {}

        async def chat(request):
            request.state.session = session
            return await follow.chat(request)

        app = once.app
        app.add_route("/follow", chat, methods=["POST"])
        async with (
            app.router.lifespan_context(app),
            httpx2.AsyncClient(transport=httpx2.ASGITransport(app=app), base_url="https://test") as client,
        ):
            question = {"message": "A table for four tonight?"}
            reply = await client.post("/chat", json=question)
            self.assertIsNone(reply.json()["meta"]["threadId"])
            opened = await client.post("/follow", json=question)
            thread_id = opened.json()["meta"]["threadId"]
            self.assertTrue(thread_id)
            resumed = await client.post("/follow", json={"message": "For six?"})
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

        session = dict(tenant_id="tenant", user_id="user")
        model = Model({"calls": [{"name": "update", "args": {"guests": 3}}]})
        store = memory_store()
        agent = Agent(model, tools=tools, storage=store, version="booking-v1")
        handler = example("http", "Share one agent").chat

        binding = (ctx.venue_id, ctx.booking_id, ctx.membership_revision)

        async def chat(request):
            if binding != (ctx.venue_id, ctx.booking_id, ctx.membership_revision):
                from starlette.responses import Response

                session.pop("thread_id", None)
                return Response(status_code=404)
            request.state.session = session
            request.state.booking = ctx
            return await handler(request)

        app = Starlette(routes=[Route("/chat", chat, methods=["POST"])])
        app.state.agent = agent
        async with httpx2.AsyncClient(transport=httpx2.ASGITransport(app=app), base_url="https://test") as client:
            response = await client.post("/chat", json={"message": "Change my booking to three"})
            pending = response.json()["meta"]["interrupt"]
            self.assertEqual(pending["changes"]["totalJPY"], {"before": 11500, "after": 15500})
            ((saved_id, operation),) = store.journals
            self.assertEqual(saved_id, session["thread_id"])
            thread = agent.thread(id=session["thread_id"])
            offer = await thread.pending(context=ctx)
            self.assertEqual(offer.id, pending["interruptId"])
            booking.commit.assert_not_called()
            decision = {"interruptId": pending["interruptId"], "approved": True}
            for field in ("venue_id", "booking_id", "membership_revision"):
                original = getattr(ctx, field)
                setattr(ctx, field, "changed")
                denied = await client.post("/chat", json=decision)
                self.assertEqual(denied.status_code, 404)
                self.assertNotIn("thread_id", session)
                booking.commit.assert_not_called()
                setattr(ctx, field, original)
                session["thread_id"] = thread.id
            for _ in range(2):
                reply = await client.post("/chat", json=decision)
                self.assertEqual(reply.json()["data"]["finishReason"], "completed")
            booking.commit.assert_called_once_with(3, "v1", operation)
