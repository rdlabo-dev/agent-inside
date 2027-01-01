import asyncio
import json
from pathlib import Path
from time import monotonic
from types import SimpleNamespace
from unittest import TestCase

from agent_inside import (
    Agent,
    AgentError,
    AgentHooks,
    AgentPlugin,
    AsyncAgentHooks,
    AsyncAgentPlugin,
    memory_storage,
    tool,
)


async def check(row):
    executed, prompts, reviewed, access = [], [], [], []

    def preview(quantity, *, context):
        executed.append("preview")
        return {"summary": "Adjust?", "revision": "1", "changes": {}}

    if row.get("action"):

        @tool(id="stock.adjust", preview=preview)
        def stock(quantity: int, *, context, revision, action_id) -> int:
            """Adjust stock."""
            executed.append(quantity)
            return quantity
    elif "batch" not in row:

        @tool()
        def stock(quantity: int) -> int:
            """Count stock."""
            executed.append(quantity)
            return quantity
    else:

        @tool()
        def stock(quantity: int, label: str) -> int:
            """Count stock."""
            executed.append(quantity)
            return quantity

    def generate(text, *, system, history, **_):
        prompts.append(json.dumps([text, system, history]))
        if len(prompts) == 1:
            if "batch" in row:
                return {
                    "calls": [
                        {"name": "stock", "args": {"quantity": q, "label": "x" * row["padding"]}} for q in row["batch"]
                    ]
                }
            return {"calls": [{"name": "stock", "args": {"quantity": row["quantity"]}}]}
        return {"text": "done"}

    def review(ctx):
        if row.get("reject") and ctx.calls:
            reviewed.append(ctx.calls[0]["args"]["quantity"])
        if row.get("alwaysReject") or (row.get("reject") and ctx.calls):
            return {"retry": {"feedback": "Review quantity"}}

    def feedback(ctx):
        if row.get("feedback"):
            return {"feedback": "REPAIR" + "x" * row["feedback"]}

    plugins = [AgentPlugin(id="review", hooks=AgentHooks(after_generate=review, on_validation_error=feedback))]
    for quantity in row.get("fixes", []):
        plugins.append(
            AgentPlugin(
                id=f"fix-{quantity}",
                hooks=AgentHooks(on_validation_error=lambda ctx, q=quantity: {"args": {"quantity": q}}),
            )
        )
    for answer in row.get("answers", []):
        plugins.append(
            AgentPlugin(
                id=answer, hooks=AgentHooks(before_generate=lambda ctx, a=answer: {"answer": a} if ctx.step else None)
            )
        )

    if timeout := row.get("timeout"):

        async def delayed(ctx):
            if not ctx.step:
                return
            await asyncio.sleep(0)
            access.append(len(ctx.get_reads()))
            end = monotonic() + timeout * 2 / 1000
            while monotonic() < end:
                pass
            try:
                access.append(len(ctx.get_reads()))
            except RuntimeError:
                access.append("expired")
            return {"answer": "late"}

        plugins.append(
            AsyncAgentPlugin(id="expired", timeout_ms=timeout, hooks=AsyncAgentHooks(before_generate=delayed))
        )

    if row.get("projection"):

        def project(ctx):
            if ctx.step:
                return {
                    "replacements": [{"read_index": 0, "result": "VIEW" + "x" * row["projection"]}],
                    "context": "HINT" + "y" * row["hint"],
                }

        plugins.append(AgentPlugin(id="view", hooks=AgentHooks(before_generate=project)))

    agent = Agent(
        SimpleNamespace(generate=generate), tools=[stock], version="1", plugins=plugins, limits={"max_steps": 2}
    )
    run = agent.run("Check stock", storage=memory_storage())
    if "batch" in row:
        with TestCase().assertRaises(AgentError) as stopped:
            await run
        assert stopped.exception.limit_reason == "request_size"
        assert not executed and len(prompts) == 1
        return
    if row.get("alwaysReject"):
        with TestCase().assertRaises(AgentError) as stopped:
            await run
        assert stopped.exception.reason == "max_steps"
    else:
        assert (await run).output == "done", row
    assert executed == row["executed"], row
    assert len(prompts) == 2, row
    if "feedback" in row:
        assert ("REPAIR" in prompts[1]) == row["included"], row
    if "reject" in row:
        assert reviewed == [row["reject"]]
    if timeout:
        assert access == [1, "expired"], access
    if row.get("projection"):
        assert "VIEW" in prompts[1] and "HINT" not in prompts[1]


for case in json.loads(Path(__file__).with_name("plugin-controls.json").read_text()):
    asyncio.run(check(case))
