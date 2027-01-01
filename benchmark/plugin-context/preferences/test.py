import asyncio
import json
from copy import deepcopy
from dataclasses import replace
from pathlib import Path
from typing import TypedDict
from unittest import TestCase

from agent_inside import Agent, AgentHooks, AgentPlugin, memory_storage, tool
from app import display_labels, order_plugins, screen

data = json.loads(Path("cases.json").read_text())


def observe(plugin, seen):
    def before_generate(ctx):
        seen.append(ctx)

        def get_reads():
            reads = ctx.get_reads()
            seen.append(reads)
            return reads

        return plugin.hooks.before_generate(replace(ctx, get_reads=get_reads))

    return AgentPlugin(id=plugin.id, hooks=AgentHooks(before_generate=before_generate))


class Status(TypedDict):
    status: str


async def measure(row, mode):
    person, selection, internal, _ = data["private"]
    context = {"person": person, "selection": selection, "allowed": True}
    requests, reads, seen = [], [], []
    names = {"order": "order_status", "receipt": "receipt_status"}

    def enabled(app):
        return app["allowed"]

    def lookup(source, app):
        assert app["allowed"] and app["person"] == person and app["selection"] == selection
        reads.append(source)
        if row.get("revoked"):
            app["allowed"] = False
        return {"status": row["status"], "internal": internal}

    @tool(enabled=enabled)
    def order_status(*, context) -> Status:
        """選択中の注文の状態を確認する"""
        return lookup("order", context)

    @tool(enabled=enabled)
    def receipt_status(*, context) -> Status:
        """選択中の領収書の状態を確認する"""
        return lookup("receipt", context)

    class Model:
        async def generate(self, text, **options):
            asking = not requests and row["reads"]
            requests.append({"question": text, **deepcopy(options)})
            assert len(requests) <= 2
            if asking:
                return {"calls": [{"name": names[source], "args": {}} for source in row["reads"]]}
            return {"text": "記録用の固定応答"}

    share = row["share"] is True
    host = ("ja-JP", "ja-JP", share) if mode == "fixed" else (row["locale"], row["renderedLocale"], share)
    config = {"tools": [order_status, receipt_status]}
    if mode in ("fixed", "plugin") and (plugins := order_plugins(*host)):
        config["plugins"] = [observe(plugin, seen) for plugin in plugins]
    agent = Agent(Model(), **config)
    storage = memory_storage()
    run = {"storage": storage, "context": context, "new_thread_id": data["thread"]}
    if mode == "ephemeral" and row["question"] == screen["question"] and (labels := display_labels(*host)):
        run["ephemeral"] = {"orderStatusLabels": labels}
    pending = agent.run(row["question"], **run)
    if row.get("revoked"):
        with TestCase().assertRaises(PermissionError):
            await pending
    else:
        result = await pending
        assert result.status == "completed" and result.output == "記録用の固定応答"
        assert result.usage.requests == len(requests)
        restored = await agent.restore(data["thread"], storage=storage, context=context)
        assert restored.output == result.output and restored.usage.requests == 0
    saved = await storage.load(data["thread"])
    assert reads == row["reads"]
    if row.get("revoked"):
        assert saved is None
    else:
        assert [m["content"] for m in saved["messages"]] == [row["question"], "記録用の固定応答"]
        assert saved["messages"][1].get("tools", []) == [
            {"name": names[source], "input": {}, "output": {"status": row["status"]}}
            for source in ([] if mode == "ephemeral" and row["ephemeral"] else reads)
        ]
    surface = str([requests, saved, seen])
    for value in [*data["private"], *screen["labels"]]:
        assert value not in surface
    return {
        "id": row["id"],
        "mode": mode,
        "reads": reads,
        "stored": saved is not None,
        "storedReads": len(saved["messages"][1].get("tools", [])) if saved else 0,
        "requests": requests,
    }


async def main():
    for row in data["cases"]:
        for mode in ("control", "fixed", "plugin", "ephemeral"):
            print(json.dumps(await measure(row, mode), ensure_ascii=False))


asyncio.run(main())
