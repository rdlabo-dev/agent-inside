"""Query a public read-only Streamable HTTP MCP server through agent-inside tools.

Connects to the keyless Streamable HTTP MCP endpoint at
``https://api.battle.training/mcp`` using Python's standard library and wraps
Season 3 arena telemetry (rules, ladders, recent matches) as ``ToolKind.READ``
tools for ``agent_inside.Agent``.

Security model:
    - Enforces a strict ``READ_ONLY_TOOLS`` allowlist so write operations such
      as ``create_bot`` or ``upload_version`` cannot be invoked.
    - Validates that the remote endpoint uses HTTPS (or localhost in tests)
      and never sends credentials or ``Authorization`` headers.

Usage:
    python examples/python/battle_training_mcp.py          # offline mock run
    python examples/python/battle_training_mcp.py --probe  # live keyless probe
"""

from __future__ import annotations

import argparse
import asyncio
import json
import urllib.request
from typing import Any, Callable
from urllib.parse import urlparse

from agent_inside import Agent, ToolKind, tool

DEFAULT_MCP_URL = "https://api.battle.training/mcp"
MCP_PROTOCOL_VERSION = "2025-03-26"
READ_ONLY_TOOLS: frozenset[str] = frozenset(
    {
        "get_rules",
        "get_ladder",
        "list_matches",
        "get_match",
        "get_bot",
        "list_bots",
        "list_ladders",
    }
)


def validate_mcp_url(url: str) -> str:
    """Ensure the remote MCP endpoint uses HTTPS (or localhost for testing)."""
    parsed = urlparse(url)
    if parsed.scheme == "https" and parsed.netloc:
        return url
    if parsed.scheme == "http" and parsed.hostname in {"127.0.0.1", "localhost"}:
        return url
    raise ValueError(f"Unsupported MCP URL scheme or host: {url!r}")


def parse_mcp_payload(raw_body: str, content_type: str) -> dict[str, Any]:
    """Parse either an ``application/json`` or ``text/event-stream`` MCP reply."""
    if "text/event-stream" in content_type.lower():
        data_lines: list[str] = []
        for raw_line in raw_body.splitlines():
            line = raw_line.strip()
            if not line:
                if data_lines:
                    payload = json.loads("\n".join(data_lines))
                    if isinstance(payload, dict) and ("result" in payload or "error" in payload):
                        return payload
                    data_lines.clear()
                continue
            if line.startswith("data:"):
                data_lines.append(line[5:].strip())
        if data_lines:
            payload = json.loads("\n".join(data_lines))
            if isinstance(payload, dict):
                return payload
        raise ValueError("Empty SSE response from MCP server")

    payload = json.loads(raw_body)
    if not isinstance(payload, dict):
        raise TypeError(f"Expected JSON object from MCP server, got {type(payload).__name__}")
    return payload


def extract_tool_payload(result: dict[str, Any]) -> Any:
    """Extract structured JSON or text content from an MCP ``tools/call`` result."""
    if "structuredContent" in result and result["structuredContent"] is not None:
        return result["structuredContent"]
    content = result.get("content")
    if isinstance(content, list):
        texts = [item.get("text", "") for item in content if isinstance(item, dict) and item.get("type") == "text"]
        joined = "\n".join(t for t in texts if t)
        if joined:
            try:
                return json.loads(joined)
            except json.JSONDecodeError:
                return joined
    return result


class StreamableHttpMcpClient:
    """Minimal keyless Streamable HTTP MCP client built on ``urllib.request``."""

    def __init__(
        self,
        mcp_url: str = DEFAULT_MCP_URL,
        timeout: float = 15.0,
        opener: Callable[..., Any] | None = None,
    ) -> None:
        self.mcp_url = validate_mcp_url(mcp_url)
        self.timeout = timeout
        self._opener = opener or urllib.request.urlopen
        self._next_id = 1

    def _headers(self, session_id: str | None = None) -> dict[str, str]:
        headers = {
            "Accept": "application/json, text/event-stream",
            "Content-Type": "application/json",
            "MCP-Protocol-Version": MCP_PROTOCOL_VERSION,
            "User-Agent": "agent-inside-battle-training-example/0.1",
        }
        if session_id:
            headers["Mcp-Session-Id"] = session_id
        return headers

    def _post(
        self,
        body: dict[str, Any],
        session_id: str | None = None,
    ) -> tuple[int, dict[str, str], str]:
        req = urllib.request.Request(
            self.mcp_url,
            data=json.dumps(body).encode("utf-8"),
            headers=self._headers(session_id),
            method="POST",
        )
        with self._opener(req, timeout=self.timeout) as resp:
            status = getattr(resp, "status", 200)
            headers = {k.lower(): v for k, v in resp.headers.items()}
            raw = resp.read().decode("utf-8", "replace")
            return status, headers, raw

    def _rpc(
        self,
        method: str,
        params: dict[str, Any] | None = None,
        session_id: str | None = None,
    ) -> tuple[dict[str, Any], str | None]:
        req_id = self._next_id
        self._next_id += 1
        body: dict[str, Any] = {"jsonrpc": "2.0", "id": req_id, "method": method}
        if params is not None:
            body["params"] = params

        status, headers, raw = self._post(body, session_id)
        if status >= 400:
            raise RuntimeError(f"HTTP {status} from MCP server on {method}")
        new_session = headers.get("mcp-session-id") or session_id
        payload = parse_mcp_payload(raw, headers.get("content-type", "application/json"))
        if "error" in payload and payload["error"] is not None:
            raise RuntimeError(f"MCP error on {method}: {payload['error']}")
        return payload.get("result", {}), new_session

    def _initialize(self) -> str | None:
        _, session_id = self._rpc(
            "initialize",
            {
                "protocolVersion": MCP_PROTOCOL_VERSION,
                "capabilities": {},
                "clientInfo": {"name": "agent-inside-battle-training", "version": "0.1.0"},
            },
        )
        status, _, _ = self._post({"jsonrpc": "2.0", "method": "notifications/initialized"}, session_id)
        if status >= 400:
            raise RuntimeError(f"HTTP {status} on notifications/initialized")
        return session_id

    def list_tools(self) -> list[dict[str, Any]]:
        """Initialize a session and return discovered MCP tools."""
        session_id = self._initialize()
        result, _ = self._rpc("tools/list", {}, session_id)
        tools = result.get("tools", [])
        return tools if isinstance(tools, list) else []

    def call_read_only_tool(
        self,
        tool_name: str,
        arguments: dict[str, Any] | None = None,
    ) -> Any:
        """Call an allowlisted read-only MCP tool and return its extracted payload."""
        if tool_name not in READ_ONLY_TOOLS:
            raise ValueError(f"Tool {tool_name!r} is not in READ_ONLY_TOOLS allowlist: {sorted(READ_ONLY_TOOLS)}")
        session_id = self._initialize()
        result, _ = self._rpc(
            "tools/call",
            {"name": tool_name, "arguments": arguments or {}},
            session_id,
        )
        if isinstance(result, dict) and result.get("isError"):
            raise RuntimeError(f"MCP tool {tool_name!r} returned an error: {result}")
        return extract_tool_payload(result if isinstance(result, dict) else {"raw": result})


def build_battle_training_tools(client: StreamableHttpMcpClient) -> list[Any]:
    """Create read-only ``agent-inside`` tools backed by a Streamable HTTP MCP client."""

    @tool(kind=ToolKind.READ, enabled=True)
    def battle_training_ladder(limit: int = 5) -> Any:
        """Fetch top bots from the public battle.training Season 3 ladder."""
        return client.call_read_only_tool("get_ladder", {"limit": limit})

    @tool(kind=ToolKind.READ, enabled=True)
    def battle_training_rules() -> Any:
        """Fetch the current battle.training arena rules."""
        return client.call_read_only_tool("get_rules", {})

    @tool(kind=ToolKind.READ, enabled=True)
    def battle_training_matches(limit: int = 5) -> Any:
        """Fetch recent matches from battle.training."""
        return client.call_read_only_tool("list_matches", {"limit": limit})

    return [battle_training_ladder, battle_training_rules, battle_training_matches]


class OfflineBattleProvider:
    """Scripted model responses; arena data comes from the read-only MCP tools."""

    def generate(self, question: str, *, history: list[dict[str, Any]], **kwargs: Any) -> dict[str, Any]:
        del question, kwargs
        if not history:
            return {"calls": [{"name": "battle_training_ladder", "args": {"limit": 3}}]}
        ladder = history[-1]["results"][0]
        return {"text": f"Top ladder snapshot: {json.dumps(ladder)}"}

    def review(self, question: str, proposal: Any, **kwargs: Any) -> str:
        del question, proposal, kwargs
        return "accept"


class _MockResponse:
    def __init__(self, payload: dict[str, Any], status: int = 200) -> None:
        self._raw = json.dumps(payload).encode("utf-8")
        self.status = status
        self.headers = {"Content-Type": "application/json", "Mcp-Session-Id": "mock-sess-1"}

    def read(self) -> bytes:
        return self._raw

    def __enter__(self) -> _MockResponse:
        return self

    def __exit__(self, *args: object) -> None:
        del args


def _mock_opener(req: urllib.request.Request, timeout: float = 15.0) -> _MockResponse:
    del timeout
    body = json.loads((req.data or b"{}").decode("utf-8"))
    method = body.get("method")
    if method == "initialize":
        return _MockResponse({"jsonrpc": "2.0", "id": body["id"], "result": {}})
    if method == "notifications/initialized":
        return _MockResponse({}, status=202)
    if method == "tools/list":
        return _MockResponse(
            {
                "jsonrpc": "2.0",
                "id": body["id"],
                "result": {"tools": [{"name": "get_ladder"}, {"name": "get_rules"}]},
            }
        )
    return _MockResponse(
        {
            "jsonrpc": "2.0",
            "id": body["id"],
            "result": {
                "structuredContent": {"entries": [{"bot": "house-starter", "rating": 847}]},
                "isError": False,
            },
        }
    )


async def run_offline() -> str:
    """Run an offline agent-inside check without network access."""
    client = StreamableHttpMcpClient(opener=_mock_opener)
    agent = Agent(OfflineBattleProvider(), tools=build_battle_training_tools(client))
    result = await agent.run("Show the top Season 3 ladder")
    return result.text


def run_probe(mcp_url: str = DEFAULT_MCP_URL) -> dict[str, Any]:
    """Run a live keyless read-only probe against https://api.battle.training/mcp."""
    client = StreamableHttpMcpClient(mcp_url=mcp_url)
    tools = client.list_tools()
    ladder = client.call_read_only_tool("get_ladder", {"limit": 3})
    return {
        "tool_count": len(tools),
        "tool_names": [t.get("name", "") for t in tools if isinstance(t, dict)],
        "ladder_preview": ladder,
    }


def main() -> None:
    """CLI entrypoint for offline demo or live keyless MCP probe."""
    parser = argparse.ArgumentParser(description="Battle.training Streamable HTTP MCP example for agent-inside")
    parser.add_argument("--mcp-url", default=DEFAULT_MCP_URL, help="Streamable HTTP MCP endpoint URL")
    parser.add_argument("--probe", action="store_true", help="Run a live keyless read-only MCP probe")
    args = parser.parse_args()

    if args.probe:
        print(json.dumps(run_probe(args.mcp_url), indent=2))
        return

    print(asyncio.run(run_offline()))


if __name__ == "__main__":
    main()
