"""Exercise the wheel's real preflight and tool-free answer path offline."""

import asyncio
import sys
from types import SimpleNamespace as NS

from agent_inside import Agent, AgentHooks, AgentPlugin, providers, tool
from agent_inside._limits import PreflightLimit, compact_json, omit_optional

arm = sys.argv[1]
specs = {
    name: dict(
        description="",
        inputSchema={"type": "object", "properties": {}},
        outputSchema={"type": "object", "description": name + "marker" + "x" * n},
    )
    for name, n in [("large", 35000), ("small", 31000)]
}


def gemini():
    model = providers._Gemini(None, "offline")
    kw = dict(system="Check", history=[], tools={k: dict(v) for k, v in specs.items()})
    for attempt in range(2):
        try:
            payload = model._payload("Check", "Check", [], [], model._config(kw["tools"], None), {})
        except PreflightLimit as e:
            assert not attempt and omit_optional(kw, e, 5, kw["tools"], "Check")
        else:
            assert attempt and "largemarker" not in compact_json(payload)
            assert ("smallmarker" in compact_json(payload)) == (arm == "D")
            return
    raise AssertionError()


class Adapter(Agent):
    def _spec(self, name, fn):
        return dict(specs[name])


@tool(enabled=True)
def large() -> dict:
    """Large."""
    return {}


@tool(enabled=True)
def small() -> dict:
    """Small."""
    return {}


async def check(target, plugin):
    seen = []

    async def create(**payload):
        seen.append(payload)
        if len(seen) == 1:
            msg = NS(content=None, tool_calls=[NS(function=NS(name=target, arguments="{}"))])
        else:
            msg = NS(content="OK", tool_calls=[])
        return NS(
            choices=[NS(message=msg, finish_reason="tool_calls" if msg.tool_calls else "stop")],
            usage=NS(total_tokens=1),
        )

    model = providers.create_openai(NS(chat=NS(completions=NS(create=create))))("test")
    plugins = [AgentPlugin(id="inspect", hooks=AgentHooks(before_generate=lambda ctx: None))] if plugin else []
    agent = Adapter(model, tools=[large, small], limits={"max_steps": 1}, plugins=plugins)
    await agent.run("check")
    assert len(seen) == 2
    assert "largemarker" not in compact_json(seen[0])
    assert ("smallmarker" in compact_json(seen[0])) == (arm == "D")
    hinted = target + "marker" in compact_json(seen[1])
    print(arm, target, plugin, hinted)
    assert hinted == ((target == "small") if arm == "D" else plugin)


gemini()
for name in specs:
    for active in [True, False]:
        asyncio.run(check(name, active))
