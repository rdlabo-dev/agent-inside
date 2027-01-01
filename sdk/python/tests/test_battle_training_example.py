"""Offline unit tests for examples/python/battle_training_mcp.py."""

from __future__ import annotations

import asyncio
import importlib.util
import json
import urllib.request
from pathlib import Path
from types import ModuleType
from typing import Any

import pytest

EXAMPLE_PATH = Path(__file__).resolve().parents[3] / "examples" / "python" / "battle_training_mcp.py"


def load_example_module() -> ModuleType:
    """Load the battle.training example module directly by path."""
    spec = importlib.util.spec_from_file_location("battle_training_mcp", EXAMPLE_PATH)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class _FakeResponse:
    def __init__(
        self,
        payload: dict[str, Any] | str,
        *,
        status: int = 200,
        content_type: str = "application/json",
    ) -> None:
        raw = payload if isinstance(payload, str) else json.dumps(payload)
        self._raw = raw.encode("utf-8")
        self.status = status
        self.headers = {"Content-Type": content_type, "Mcp-Session-Id": "test-sess-42"}

    def read(self) -> bytes:
        return self._raw

    def __enter__(self) -> _FakeResponse:
        return self

    def __exit__(self, *args: object) -> None:
        del args


def _make_recording_opener(calls: list[dict[str, Any]], *, sse: bool = False):
    def _opener(req: urllib.request.Request, timeout: float = 15.0) -> _FakeResponse:
        del timeout
        body = json.loads((req.data or b"{}").decode("utf-8"))
        headers = {k.lower(): v for k, v in req.header_items()}
        calls.append({"url": req.full_url, "body": body, "headers": headers})
        method = body.get("method")
        if method == "initialize":
            return _FakeResponse({"jsonrpc": "2.0", "id": body["id"], "result": {}})
        if method == "notifications/initialized":
            return _FakeResponse({}, status=202)
        if method == "tools/list":
            return _FakeResponse(
                {
                    "jsonrpc": "2.0",
                    "id": body["id"],
                    "result": {"tools": [{"name": "get_ladder"}, {"name": "get_rules"}]},
                }
            )
        if method == "tools/call":
            tool_name = body["params"]["name"]
            payload = {
                "jsonrpc": "2.0",
                "id": body["id"],
                "result": {
                    "structuredContent": {"tool": tool_name, "ok": True},
                    "isError": False,
                },
            }
            if sse:
                sse_body = f"event: message\ndata: {json.dumps(payload)}\n\n"
                return _FakeResponse(sse_body, content_type="text/event-stream")
            return _FakeResponse(payload)
        raise AssertionError(f"Unexpected method: {method}")

    return _opener


def test_mcp_client_parses_sse_and_sends_no_auth_header() -> None:
    mod = load_example_module()
    calls: list[dict[str, Any]] = []
    client = mod.StreamableHttpMcpClient(opener=_make_recording_opener(calls, sse=True))

    tools = client.list_tools()
    assert [t["name"] for t in tools] == ["get_ladder", "get_rules"]

    ladder = client.call_read_only_tool("get_ladder", {"limit": 3})
    assert ladder == {"tool": "get_ladder", "ok": True}

    for call in calls:
        assert "authorization" not in call["headers"]


def test_mcp_client_blocks_write_tools_and_insecure_urls() -> None:
    mod = load_example_module()
    with pytest.raises(ValueError, match="Unsupported MCP URL"):
        mod.StreamableHttpMcpClient(mcp_url="http://example.com/mcp")

    client = mod.StreamableHttpMcpClient(opener=_make_recording_opener([]))
    with pytest.raises(ValueError, match="READ_ONLY_TOOLS"):
        client.call_read_only_tool("create_bot", {})
    with pytest.raises(ValueError, match="READ_ONLY_TOOLS"):
        client.call_read_only_tool("upload_version", {})


def test_offline_agent_run() -> None:
    mod = load_example_module()
    text = asyncio.run(mod.run_offline())
    assert "house-starter" in text
