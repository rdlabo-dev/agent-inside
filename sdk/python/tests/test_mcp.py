"""Exercise the installed wheel over Streamable HTTP without a socket or API key."""

import asyncio
import json
import unittest
from pathlib import Path
from typing import TypedDict
from unittest.mock import patch

import httpx2 as httpx
from agent_inside import Agent, ToolKind, tool
from agent_inside.mcp import create_mcp_server
from mcp import Client, MCPError
from mcp.client.streamable_http import streamable_http_client

TRANSPORT = json.loads((Path(__file__).resolve().parents[3] / "test/fixtures/mcp-transport.json").read_text())


class SharedTools(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.calls = []
        self.lookups = 0
        self.grants = ["read", "staff"]

        def tools_for(venue, scopes):
            @tool(kind=ToolKind.READ, enabled=True)
            async def tables(guests: int, terrace: bool | None = None) -> list[str]:
                """Find tables tonight"""
                await asyncio.sleep(0)
                self.calls.append((venue, guests, terrace))
                return [venue, "7 pm"]

            @tool(kind=ToolKind.READ, enabled=True)
            def notes():
                """Private staff notes"""
                raise AssertionError("private")

            granted = set(self.grants).intersection(scopes)
            return [tables, notes] if {"read", "staff"} <= granted else [tables] if "read" in granted else []

        self.tools_for = tools_for

        async def resolve(request):
            # Synthetic credentials only. Production uses verified identity and scopes.
            self.lookups += 1
            venue = {"Bearer a": "North", "Bearer b": "South"}.get(request.headers.get("authorization"))
            return tools_for(venue, ["read"]) if venue else []

        self.app = create_mcp_server("restaurant", tools=resolve, allowed_hosts=["test"])
        self.client = httpx.AsyncClient(transport=httpx.ASGITransport(app=self.app), base_url="https://test")
        self.addAsyncCleanup(self.client.aclose)

    async def send(self, method, params, token="a", **headers):
        return await self.client.post(
            "/mcp",
            json={"jsonrpc": "2.0", "id": 1, "method": method, "params": params},
            headers={
                "Authorization": "Bearer " + token,
                "Accept": "application/json, text/event-stream",
                **headers,
            },
        )

    async def call(self, name, args, token="a"):
        response = await self.send("tools/call", {"name": name, "arguments": args}, token)
        self.assertEqual(response.status_code, 200, response.text)
        return response.json()["result"]

    async def test_host_consumption_uses_exact_preview_and_private_key(self):
        grants = []
        writes = []
        revision = "r1"
        details = {}

        @tool(
            enabled=True,
            preview=lambda guests: dict(
                summary="Change?", revision=revision, changes={"guests": {"after": guests}}, **details
            ),
        )
        def change(guests: int, *, expected_version, idempotency_key):
            """Change the reservation."""
            writes.append((guests, expected_version, idempotency_key))
            return "saved"

        keys = []

        def consume(request, offer):
            nonlocal revision
            keys.append(offer["key"])
            name, args, preview = offer["name"], offer["input"], offer["preview"]
            self.assertEqual((name, args, preview["revision"]), ("change", {"guests": 3}, "r1"))
            if grants:
                if grants[-1] == "stale":
                    revision = "r2"
                return grants.pop()

        app = create_mcp_server("test", tools=[change], allowed_hosts=["test"], version="1", consume_approval=consume)
        async with (
            app.router.lifespan_context(app),
            httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="https://test") as client,
        ):
            self.client = client
            for expected in ("confirmation_required", "completed", "confirmation_required"):
                if expected == "completed":
                    grants.append("private-key")
                result = await self.call("change", {"guests": 3})
                self.assertEqual(result["structuredContent"]["status"], expected)
                self.assertNotIn("private-key", str(result))
            self.assertEqual(writes, [(3, "r1", "private-key")])
            self.assertEqual(keys, [TRANSPORT["approvalKey"]] * 3)
            details["warnings"] = ("Check seats",)
            grants.append("second-key")
            same = await self.call("change", {"guests": 3})
            self.assertEqual(same["structuredContent"]["status"], "completed")
            self.assertNotEqual(keys[-1], TRANSPORT["approvalKey"])
            grants.append("stale")
            changed = await self.call("change", {"guests": 3})
            self.assertEqual(changed["structuredContent"]["status"], "confirmation_required")
            self.assertEqual(writes, [(3, "r1", "private-key"), (3, "r1", "second-key")])

    async def test_unpaged_list_rejects_cursor(self):
        async with self.app.router.lifespan_context(self.app):
            response = await self.send("tools/list", {"cursor": TRANSPORT["invalidCursor"]})
        self.assertEqual(response.json()["error"]["code"], TRANSPORT["invalidParams"])

    def test_mcp_requires_explicit_availability(self):
        def stock():
            return 1

        for fn in (stock, tool(kind=ToolKind.READ)(lambda: 1)):
            with self.assertRaisesRegex(ValueError, "Declare enabled"):
                create_mcp_server("shop", tools=[fn], allowed_hosts=["test"])

    def test_invalid_transport_settings_fail_at_registration(self):
        @tool(kind=ToolKind.READ, enabled=True)
        def stock():
            return 12

        for options in (
            {"tool_metadata": {"stock": {}}},
            {"tool_metadata": {stock: {"readOnlyHint": False}}},
            {"tool_metadata": {lambda: 0: {}}},
            {"page_size": 0},
            {"operation": self.fail},
            {"consume_approval": self.fail, "version": None},
            {"max_result_bytes": 255},
            {"tool_metadata": {stock: {"title": "duplicate"}}},
        ):
            with self.subTest(options=options), self.assertRaises(ValueError):
                create_mcp_server("shop", tools=[stock], allowed_hosts=["test"], **options)

    def test_sdk_options_cannot_replace_tool_dispatch_or_schema_checks(self):
        for key in ("on_list_tools", "on_call_tool", "get_tool_input_schema", "unknown_callback"):
            with self.subTest(key=key), self.assertRaises(TypeError):
                create_mcp_server("shop", tools=[], allowed_hosts=["test"], **{key: lambda *_: None})

    async def test_shared_mcp_transport(self):
        fixture = TRANSPORT

        @tool(kind=ToolKind.READ, enabled=True)
        def stock():
            return {"count": 1}

        @tool(kind=ToolKind.READ, enabled=True)
        def report():
            return {"text": "€" * 60}

        app = create_mcp_server(
            "shop",
            tools=[stock, report],
            allowed_hosts=["test"],
            page_size=fixture["pageSize"],
            max_result_bytes=fixture["maxResultBytes"],
        )
        async with (
            app.router.lifespan_context(app),
            httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="https://test") as client,
        ):
            self.client = client
            params = {}
            for names in fixture["pages"]:
                page = (await self.send("tools/list", params)).json()["result"]
                self.assertEqual([tool["name"] for tool in page["tools"]], names)
                params = {"cursor": page["nextCursor"]} if "nextCursor" in page else {}
            self.assertFalse(params)
            error = (await self.send("tools/list", {"cursor": fixture["invalidCursor"]})).json()["error"]
            self.assertEqual(error["code"], fixture["invalidParams"])
            for case in fixture["calls"]:
                result = await self.call(case["name"], {})
                self.assertEqual(result.get("isError", False), case["isError"])

    async def test_sdk_resources_prompts_and_tool_metadata(self):
        from mcp import types

        @tool(enabled=True, kind=ToolKind.READ, title="Inventory", to_model_output=lambda row: row["public"])
        def stock():
            return {"public": 12, "cost": "private"}

        async def resources(ctx, params):
            first = params.cursor is None
            name = "stock" if first else "help"
            return types.ListResourcesResult(
                resources=[types.Resource(uri="shop://" + name, name=name)],
                next_cursor=TRANSPORT["hostCursor"] if first else None,
            )

        async def resource(ctx, params):
            return types.ReadResourceResult(contents=[types.TextResourceContents(uri=params.uri, text="12")])

        async def prompts(ctx, params):
            return types.ListPromptsResult(prompts=[types.Prompt(name="count")])

        async def prompt(ctx, params):
            return types.GetPromptResult(
                messages=[types.PromptMessage(role="user", content=types.TextContent(type="text", text="count"))]
            )

        app = create_mcp_server(
            "shop",
            title="Shop",
            page_size=1,
            tools=[stock],
            allowed_hosts=["test"],
            tool_metadata={stock: {"openWorldHint": False, "_meta": {"app/view": "card"}}},
            on_list_resources=resources,
            on_read_resource=resource,
            on_list_prompts=prompts,
            on_get_prompt=prompt,
        )
        async with (
            app.router.lifespan_context(app),
            httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="https://test") as client,
        ):
            self.client = client

            async def fetch(method, **params):
                return (await self.send(method, params)).json()["result"]

            listed = (await fetch("tools/list"))["tools"][0]
            self.assertEqual(listed["title"], "Inventory")
            self.assertFalse(listed["annotations"]["openWorldHint"])
            self.assertEqual(listed["_meta"]["app/view"], "card")
            self.assertNotIn("private", str(await self.call("stock", {})))
            first = await fetch("resources/list")
            self.assertEqual([r["name"] for r in first["resources"]], ["stock"])
            self.assertEqual(first["nextCursor"], TRANSPORT["hostCursor"])
            last = await fetch("resources/list", cursor=first["nextCursor"])
            self.assertEqual([r["name"] for r in last["resources"]], ["help"])
            self.assertNotIn("nextCursor", last)
            self.assertEqual((await fetch("resources/read", uri="shop://stock"))["contents"][0]["text"], "12")
            self.assertEqual((await fetch("prompts/list"))["prompts"][0]["name"], "count")
            self.assertEqual((await fetch("prompts/get", name="count"))["messages"][0]["content"]["text"], "count")

    async def test_chat_and_mcp_share_the_app_limit_and_operation_id(self):
        # One paid quote per staff member. The app owns the receipt and
        # provides the authenticated user and operation independently of tool arguments.
        receipts = {}

        @tool(kind=ToolKind.READ, enabled=True)
        def quote(guests: int, *, context) -> str:
            user, operation = context
            if user not in receipts:
                receipts[user] = (operation, guests, f"¥{guests * 4000}")
            saved, count, price = receipts[user]
            return price if (operation, guests) == (saved, count) else "Limit reached"

        class Model:
            def generate(self, question, *, history, **kwargs):
                if history:
                    return {"text": history[-1]["results"][0]}
                return {"calls": [{"name": "quote", "args": {"guests": guests}}]}

            def review(self, *args, **kwargs):
                return "accept"

        agent = Agent(Model(), tools=[quote])
        fixture = Path(__file__).resolve().parents[3] / "test/fixtures/tool-contract/quotes.json"
        current = None
        app = create_mcp_server("shop", tools=[quote], context=lambda request: current, allowed_hosts=["test"])
        async with (
            app.router.lifespan_context(app),
            httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="https://test") as client,
            Client(streamable_http_client("https://test/mcp", http_client=client)) as mcp,
        ):
            for row in json.loads(fixture.read_text()):
                current = row["user"], row["operation"]
                guests = row["guests"]
                if row["via"] == "chat":
                    actual = (await agent.run(f"For {guests}?", context=current)).text
                else:
                    actual = (await mcp.call_tool("quote", {"guests": guests})).structured_content
                self.assertEqual(actual, row["expected"])
        self.assertEqual(receipts, {"alice": ("first", 2, "¥8000"), "bob": ("first", 3, "¥12000")})

    async def test_reuse_static_chat_tools_with_request_access(self):

        @tool(kind=ToolKind.READ, enabled=lambda ctx: ctx["open"])
        def tables():
            return "available"

        tools = [tables]
        owner = {"open": True}
        app = create_mcp_server("restaurant", tools=tools, context=lambda request: owner, allowed_hosts=["test"])
        async with (
            app.router.lifespan_context(app),
            httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="https://test") as client,
            Client(streamable_http_client("https://test/mcp", http_client=client)) as mcp,
        ):
            self.assertEqual([t.name for t in (await mcp.list_tools()).tools], ["tables"])
            owner["open"] = False
            with self.assertRaises(MCPError):
                await mcp.call_tool("tables", {})

    async def test_mixed_catalog_keeps_drafts_inert_and_hides_unversioned_writes(self):

        @tool(enabled=True, kind=ToolKind.ACTION, preview=lambda: self.fail("hidden approval"))
        def reserve(*, expected_version):
            self.fail("unversioned write")

        @tool(enabled=True, kind=ToolKind.PROPOSAL)
        def edit(guests: int):
            self.fail("executed draft")

        @tool(kind=ToolKind.READ, enabled=True)
        def tables():
            return "available"

        tools = [tables, edit, reserve]
        app = create_mcp_server("restaurant", tools=tools, allowed_hosts=["test"])
        async with (
            app.router.lifespan_context(app),
            httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="https://test") as client,
            Client(streamable_http_client("https://test/mcp", http_client=client)) as mcp,
        ):
            self.assertEqual([t.name for t in (await mcp.list_tools()).tools], TRANSPORT["withoutApprovalHost"])
            result = await mcp.call_tool("edit", {"guests": 4})
            self.assertEqual(result.structured_content, TRANSPORT["proposal"])
            with self.assertRaises(MCPError):
                await mcp.call_tool("reserve", {})

    async def test_request_catalog_can_reuse_the_versioned_agents_functions(self):

        @tool(kind=ToolKind.READ, enabled=True)
        def tables():
            return "available"

        @tool(enabled=True, kind=ToolKind.ACTION, preview=tables)
        def reserve(*, expected_version):
            self.fail("writes require the host journal")

        tools = [tables, reserve]
        Agent(None, tools=tools, storage=lambda _: None, version="agent-v1")
        app = create_mcp_server("restaurant", tools=lambda request: tools, allowed_hosts=["test"], version="server-v2")
        async with (
            app.router.lifespan_context(app),
            httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="https://test") as client,
            Client(streamable_http_client("https://test/mcp", http_client=client)) as mcp,
        ):
            self.assertEqual([t.name for t in (await mcp.list_tools()).tools], ["tables"])
            with self.assertRaises(MCPError):
                await mcp.call_tool("reserve", {})

    async def test_chat_preview_is_not_an_mcp_read(self):

        @tool(kind=ToolKind.READ, enabled=True)
        def stock():
            return 1

        def hidden(context):
            self.fail("A chat-only predicate must not run through MCP")

        @tool(kind=ToolKind.READ, enabled=hidden)
        def quote():
            self.fail("A chat-only preview must not run through MCP")

        @tool(enabled=True, kind=ToolKind.ACTION, preview=quote)
        def reserve(*, expected_version):
            self.fail("No write")

        tools = [reserve, stock]
        app = create_mcp_server("restaurant", tools=tools, allowed_hosts=["test"])
        async with (
            app.router.lifespan_context(app),
            httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="https://test") as client,
            Client(streamable_http_client("https://test/mcp", http_client=client)) as mcp,
        ):
            self.assertEqual([entry.name for entry in (await mcp.list_tools()).tools], ["stock"])
            self.assertFalse((await mcp.call_tool("stock", {})).is_error)
            with self.assertRaises(MCPError):
                await mcp.call_tool("preview_reserve", {})

    async def test_chat_and_official_client(self):
        async with self.app.router.lifespan_context(self.app):

            class Model:
                def generate(model, question, *, history, tools, **kwargs):
                    if not history:
                        self.schema = tools["tables"]["parameters"]
                        self.assertIn("notes", tools)
                        return {"calls": [{"name": "tables", "args": {"guests": 4}}]}
                    return {"text": " ".join(history[-1]["results"][0])}

                def review(model, *args, **kwargs):
                    return "accept"

            agent = Agent(Model(), tools=self.tools_for("North", self.grants))
            result = await agent.run("A table for four tonight?")
            self.assertEqual(result.text, "North 7 pm")
            self.client.headers["Authorization"] = "Bearer a"
            transport = streamable_http_client("https://test/mcp", http_client=self.client)
            async with Client(transport) as client:
                self.assertEqual(client.protocol_version, "2026-07-28")
                tools = (await client.list_tools()).tools
                self.assertEqual([t.name for t in tools], ["tables"])
                self.assertEqual(tools[0].input_schema, self.schema)
                self.assertEqual(tools[0].output_schema, {"type": "array", "items": {"type": "string"}})
                before = self.lookups
                reply = await client.call_tool("tables", {"guests": 4})
                self.assertEqual(self.lookups, before + 1)
                self.assertEqual(reply.structured_content, ["North", "7 pm"])
                self.assertEqual(json.loads(reply.content[0].text), reply.structured_content)
                self.grants.clear()
                with self.assertRaises(MCPError):
                    await client.call_tool("tables", {"guests": 4})
                self.assertEqual((await client.list_tools()).tools, [])
            self.assertEqual(self.calls, [("North", 4, None)] * 2)

    async def test_versioned_action_requires_host_approval_and_recovers_after_disconnect(self):
        for case in ("completed", "projected", "oversized", "not_executed"):
            with self.subTest(receipt=case):
                await self._versioned_action(case)

    async def _versioned_action(self, case):

        state = {"revision": "internal", "allowed": True, "approved": False}
        writes = []

        class Journal:
            saved = None

            def load(self):
                return self.saved

            def pending(self, record):
                if self.saved and self.saved["state"] == "claimed":
                    return False
                self.saved = record
                return True

            def approve(self, record, *, context):
                if not context["approved"] or record != self.saved:
                    return False
                return {"approved": record, "authorized": True, "valid": True, "revision": context["revision"]}

            def claim(self, record):
                if self.saved != {**record, "state": "pending"}:
                    return False
                self.saved = record
                return {"claimed": record, "valid": True, "revision": state["revision"], "authorized": True}

            def reconcile(self, call):
                if case == "not_executed" and state.get("online"):
                    return {"status": "not_executed"}
                return (
                    {"status": "completed", "text": "private receipt"}
                    if writes and state.get("online")
                    else {"status": "unknown"}
                )

        journal = Journal()

        def preview(guests: int, note, *, context):
            self.assertIsNone(note)
            return {
                "summary": "Change",
                "changes": {"guests": {"after": guests}},
                "revision": context["revision"],
            }

        @tool(kind=ToolKind.READ, enabled=lambda ctx: ctx.get("view", True))
        def estimate(guests: int, note: str | None = None, *, context):
            return {"summary": preview(guests, note, context=context)["summary"]}

        @tool(
            kind=ToolKind.ACTION,
            enabled=lambda ctx: ctx["allowed"],
            preview=preview,
            to_model_output=None if case == "completed" else lambda _: "Saved" if case == "projected" else "€" * 500,
        )
        def update(guests: int, note: str | None = None, *, context, expected_version, idempotency_key):
            """Update seats."""
            self.assertEqual(idempotency_key, "booking-1")
            self.assertIs(context, state)
            self.assertEqual(expected_version, context["revision"])
            writes.append(guests)
            raise OSError("connection lost")

        tools = [estimate, update]
        app = create_mcp_server(
            "test",
            tools=tools,
            context=lambda req: state,
            allowed_hosts=["test"],
            version="1",
            max_result_bytes=512,
            operation=lambda req, name, args: ("booking-1", journal),
        )
        transport = httpx.ASGITransport(app=app)
        async with (
            app.router.lifespan_context(app),
            httpx.AsyncClient(transport=transport, base_url="https://test") as client,
        ):
            self.client = client
            args = {"guests": 4}
            offered = (await self.send("tools/list", {})).json()["result"]["tools"]
            self.assertEqual(
                {t["name"]: t["annotations"]["readOnlyHint"] for t in offered},
                {"update": False, "estimate": True},
            )
            state["view"] = False
            denied = await self.send("tools/call", {"name": "estimate", "arguments": args})
            self.assertEqual(denied.json()["error"], {"code": -32602, "message": "Unknown tool"})
            state["view"] = True
            quote = await self.call("estimate", args)
            self.assertEqual(quote["structuredContent"]["summary"], "Change")
            self.assertNotIn("internal", str(quote))
            self.assertIsNone(journal.saved)
            self.assertTrue((await self.call("update", {**args, "context": {}}))["isError"])
            self.assertEqual((await self.call("update", args))["structuredContent"]["status"], "confirmation_required")
            checks = []

            async def recheck(ctx, params):
                from mcp import types

                checks.append(params.message)
                return types.ElicitResult(action="accept", content={"recheck": True})

            transport = streamable_http_client("https://test/mcp", http_client=client)
            async with Client(transport, elicitation_callback=recheck) as peer:
                await peer.list_tools()
                result = await peer.call_tool("update", args)
                self.assertEqual(result.structured_content, TRANSPORT["pending"])
                self.assertEqual(len(checks), 1)
                self.assertEqual(writes, [])
            state["approved"] = True
            state["allowed"] = False
            self.assertEqual(
                (await self.send("tools/call", {"name": "update", "arguments": args})).json()["error"]["code"],
                -32602,
            )
            state.update(allowed=True, revision="v2")
            self.assertEqual((await self.call("update", args))["structuredContent"]["status"], "confirmation_required")
            self.assertEqual(writes, [])
            self.assertTrue((await self.call("update", {"guests": 5}))["isError"])
            uncertain = await self.call("update", args)
            self.assertTrue(uncertain["isError"])
            self.assertEqual(uncertain["structuredContent"], TRANSPORT["outcome_unknown"])
            self.assertEqual(writes, [4])
            state["online"] = True
            for _ in range(2):
                reply = await self.call("update", args)
                self.assertEqual(reply["structuredContent"], TRANSPORT[case])
                self.assertEqual(reply.get("isError", False), case == "not_executed")
                self.assertNotIn("private", str(reply))
            self.assertEqual(writes, [4])

    async def test_read_grant_tracks_membership_on_every_list_and_call(self):
        fixture = Path(__file__).resolve().parents[3] / "test/fixtures/mcp-access.json"
        async with self.app.router.lifespan_context(self.app):
            for case in json.loads(fixture.read_text()):
                self.grants = case["current"]
                offered = (await self.send("tools/list", {})).json()["result"]["tools"]
                self.assertEqual([tool["name"] for tool in offered], case["visible"])
                for name in ("tables", "notes"):
                    before = len(self.calls)
                    reply = await self.send("tools/call", {"name": name, "arguments": {"guests": 2}})
                    if name in case["visible"]:
                        self.assertIn("result", reply.json())
                        self.assertEqual(len(self.calls), before + 1)
                    else:
                        self.assertEqual(reply.json()["error"]["code"], -32602)
                        self.assertEqual(len(self.calls), before)

    @patch.object(Agent, "__init__", side_effect=AssertionError("Direct reads need no chat agent"))
    async def test_isolation_and_direct_calls(self, _agent_init):
        async with self.app.router.lifespan_context(self.app):
            self.assertEqual((await self.send("tools/list", {}, "bad")).json()["result"]["tools"], [])
            self.assertEqual((await self.send("tools/list", {}, Origin="https://other")).status_code, 403)
            for name in ("notes", "unknown"):
                denied = await self.send("tools/call", {"name": name, "arguments": {}})
                self.assertEqual(denied.json()["error"], {"code": -32602, "message": "Unknown tool"})
            for args in (
                {},
                {"guests": True},
                {"guests": 4.0},
                {"guests": 2**53},
                {"guests": 4, "venue": "South"},
            ):
                self.assertTrue((await self.call("tables", args))["isError"])
            self.assertEqual(self.calls, [])
            replies = await asyncio.gather(*(self.call("tables", {"guests": 4}, token) for token in ("a", "b")))
            self.assertEqual([r["structuredContent"]["result"][0] for r in replies], ["North", "South"])
            self.assertEqual(len(self.calls), 2)

    async def test_explicit_null_is_structured_content_on_modern_http(self):
        @tool(kind=ToolKind.READ, enabled=True)
        def price(value: int | None) -> int | None:
            return value

        @tool(kind=ToolKind.READ, enabled=True)
        def label() -> str:
            return "null"

        replies = []

        async def capture(response):
            await response.aread()
            replies.append(response.json()["result"])

        app = create_mcp_server("shop", tools=[price, label], allowed_hosts=["test"])
        async with (
            app.router.lifespan_context(app),
            httpx.AsyncClient(
                transport=httpx.ASGITransport(app=app), base_url="https://test", event_hooks={"response": [capture]}
            ) as http,
            Client(streamable_http_client("https://test/mcp", http_client=http)) as client,
        ):
            self.assertEqual(client.protocol_version, "2026-07-28")
            self.assertIsNotNone((await client.list_tools()).tools[0].output_schema)
            for value in TRANSPORT["nullable"]:
                reply = await client.call_tool("price", {"value": value})
                self.assertEqual(replies[-1]["structuredContent"], value)
                self.assertEqual(reply.structured_content, value)
                self.assertEqual(json.loads(reply.content[0].text), value)
            self.assertEqual((await client.call_tool("label", {})).structured_content, "null")
            self.assertEqual(replies[-1]["structuredContent"], "null")
            self.assertTrue((await client.call_tool("price", {"value": "bad"})).is_error)
            self.assertNotIn("structuredContent", replies[-1])

    async def test_legacy_nullable_record_preserves_the_existing_wire_shape(self):
        class Price(TypedDict):
            value: int

        @tool(kind=ToolKind.READ, enabled=True)
        def price(available: bool) -> Price | None:
            return {"value": 12} if available else None

        app = create_mcp_server("test", tools=lambda _: [price], allowed_hosts=["test"])
        transport = httpx.ASGITransport(app=app)
        async with (
            app.router.lifespan_context(app),
            httpx.AsyncClient(transport=transport, base_url="https://test") as client,
        ):
            self.client = client
            listed = (await self.send("tools/list", {})).json()["result"]["tools"][0]
            record, missing = listed["outputSchema"]["anyOf"]
            self.assertEqual(record["required"], ["value"])
            self.assertEqual(missing["properties"]["result"], {"type": "null"})
            self.assertEqual((await self.call("price", {"available": True}))["structuredContent"], {"value": 12})
            self.assertEqual((await self.call("price", {"available": False}))["structuredContent"], {"result": None})

    async def test_mismatched_result_never_reaches_the_client(self):
        class Slot(TypedDict):
            time: str

        @tool(kind=ToolKind.READ, enabled=True)
        def tables() -> list[Slot]:
            return [{"time": "19:00", "guest": "private"}]

        app = create_mcp_server("test", tools=lambda _: [tables], allowed_hosts=["test"])
        transport = httpx.ASGITransport(app=app)
        async with (
            app.router.lifespan_context(app),
            httpx.AsyncClient(transport=transport, base_url="https://test") as client,
        ):
            self.client = client
            schema = (await self.send("tools/list", {})).json()["result"]["tools"][0]["outputSchema"]
            self.assertEqual(schema["properties"]["result"]["type"], "array")
            result = await self.call("tables", {})
            self.assertTrue(result["isError"])
            self.assertNotIn("private", str(result))

    async def test_paged_read_advertises_both_results_and_bounds_cursors_by_code_point(self):
        @tool(kind=ToolKind.READ, enabled=True, paginate=True)
        def stock() -> list[str]:
            self.calls.append("read")
            return ["red"]

        app = create_mcp_server("test", tools=[stock], allowed_hosts=["test"])
        async with (
            app.router.lifespan_context(app),
            httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="https://test") as client,
        ):
            self.client = client
            listed = (await self.send("tools/list", {})).json()["result"]["tools"][0]
            full, page = listed["outputSchema"]["properties"]["result"]["anyOf"]
            self.assertEqual(full["type"], "array")
            self.assertIn("nextCursor", page["properties"])
            cursor = "🍷" * listed["inputSchema"]["properties"]["cursor"]["maxLength"]
            self.assertEqual((await self.call("stock", {}))["structuredContent"], {"result": ["red"]})
            restarted = (await self.call("stock", {"cursor": cursor}))["structuredContent"]["result"]
            self.assertTrue(restarted["restarted"])
            self.assertEqual(json.loads(restarted["text"]), ["red"])
            self.assertTrue((await self.call("stock", {"cursor": cursor + "x"}))["isError"])
            self.assertEqual(self.calls, ["read", "read"])

    async def test_catalog_failure_keeps_private_details_out_of_responses(self):
        def resolve(request):
            raise RuntimeError("private details")

        app = create_mcp_server("test", tools=resolve, allowed_hosts=["test"])
        transport = httpx.ASGITransport(app=app)
        async with (
            app.router.lifespan_context(app),
            httpx.AsyncClient(transport=transport, base_url="https://test") as client,
        ):
            self.client = client
            result = await self.send("tools/list", {})
            self.assertEqual(result.json()["error"], {"code": -32603, "message": "Tool catalog unavailable"})

    async def test_fail_closed_catalog(self):
        self.assertEqual(self.tools_for("North", []), [])
        self.grants.clear()
        self.assertEqual(self.tools_for("North", ["read"]), [])

    async def test_modern_transport_errors(self):
        modern = TRANSPORT["modern"]
        async with self.app.router.lifespan_context(self.app):
            for case in modern["reject"]:
                with self.subTest(case=case):
                    headers = {
                        "MCP-Protocol-Version": modern["version"],
                        "Mcp-Method": case["method"],
                        **case["headers"],
                    }
                    meta = {
                        "io.modelcontextprotocol/protocolVersion": case.get("bodyVersion", modern["version"]),
                        "io.modelcontextprotocol/clientInfo": {"name": "test", "version": "1"},
                        "io.modelcontextprotocol/clientCapabilities": {},
                    }
                    response = await self.send(case["method"], {"_meta": meta}, **headers)
                    self.assertEqual(response.status_code, case["status"], response.text)
                    error = response.json()["error"]
                    self.assertEqual(error["code"], case["code"])
                    if "bodyVersion" in case:
                        self.assertIn(modern["version"], error["data"]["supported"])
            self.assertEqual(self.calls, [])

    async def test_default_quota_spans_callers_and_recovers(self):
        limit = TRANSPORT["defaultCallsPerSecond"]
        async with self.app.router.lifespan_context(self.app):
            with patch("agent_inside.mcp.monotonic", return_value=0) as clock:
                for _ in range(limit):
                    self.assertFalse((await self.call("tables", {"guests": 4})).get("isError"))
                clock.return_value = 0.999
                self.assertTrue((await self.call("tables", {"guests": 4}, "b"))["isError"])
                self.assertEqual(len(self.calls), limit)
                clock.return_value = 1
                await self.call("tables", {"guests": 4}, "b")
                self.assertEqual(len(self.calls), limit + 1)

    async def test_private_failures_and_shared_rate_limit(self):
        @tool(kind=ToolKind.READ, enabled=True)
        def lookup(key: str):
            self.calls.append(key)
            if key == "fail":
                raise ValueError("private details")
            return {"data": "x" * (1024 * 1024) if key == "big" else key}

        app = create_mcp_server("test", tools=lambda request: [lookup], allowed_hosts=["test"], max_calls_per_second=2)
        transport = httpx.ASGITransport(app=app)
        async with (
            app.router.lifespan_context(app),
            httpx.AsyncClient(transport=transport, base_url="https://test") as client,
        ):
            self.client = client
            with patch("agent_inside.mcp.monotonic", side_effect=[1, 1, 1, 2]):
                for key, message in (
                    ("fail", "Tool failed"),
                    ("big", "Result too large"),
                    ("skip", "Rate limit exceeded"),
                ):
                    result = await self.call("lookup", {"key": key})
                    self.assertTrue(result["isError"])
                    self.assertEqual(result["content"][0]["text"], message)
                    self.assertNotIn("structuredContent", result)
                self.assertEqual((await self.call("lookup", {"key": "ok"}))["structuredContent"], {"data": "ok"})
            self.assertEqual(self.calls, ["fail", "big", "ok"])


if __name__ == "__main__":
    unittest.main()
