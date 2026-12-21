"""Use the installed wheel as a client of the shared offline replays."""

import asyncio
import json
import sys
from pathlib import Path

from agent_inside import Metered, ToolKind, tool

# Share the offline host fixtures. The SDK itself comes from the installed wheel.
sys.path.append(str(Path(__file__).resolve().parents[2] / "sdk/python/tests"))
from thread_store import action_thread  # noqa: E402


async def replay(case):
    charges = iter(case["charges"])
    approvals = []
    prompts, rubrics = [], []
    calls, reviewed, generations, evidence, offered = [], [], [], [], []

    async def stock(sku: str) -> int:
        calls.append("stock:" + sku)
        return 12 if sku == "red" else 4

    @tool(kind=ToolKind.ACTION)
    async def reserve(sku: str, *, expected_version) -> str:
        assert expected_version == "v1"
        calls.append("reserve:" + sku)
        return f"Reserved {sku}."

    class Provider:
        def classify(self, question):
            return Metered(None, **next(charges))

        def generate(self, question, *, history, tier, tools, system):
            prompts.append(system)
            if history and "results" in history[-1]:
                evidence.append(history[-1]["results"])
            offered.append(list(tools))
            generations.append(tier)
            return Metered(case["steps"][len(generations) - 1], **next(charges))

        def review(self, question, proposal, **context):
            rubrics.append(json.dumps(context["rubric"], ensure_ascii=False, separators=(",", ":")))
            reviewed.append(proposal["name"] + ":" + proposal["args"]["sku"])
            return Metered(case["reviews"][len(reviewed) - 1][1], **next(charges))

    thread = action_thread(Provider(), [stock, reserve])
    limits = {"max_parallel_reads": 2}
    if "maxSteps" in case:
        limits["max_steps"] = case["maxSteps"]
    if "maxTokens" in case:
        limits["token_budget"] = case["maxTokens"]
    result = await thread.run(case["question"], limits=limits)
    usage = result.usage
    if result.interrupt:
        approvals.append(
            {
                "name": result.interrupt.preview["summary"],
                "args": result.interrupt.preview["changes"]["selection"]["after"],
            }
        )
        if case.get("approved"):
            result = await thread.resume(interrupt_id=result.interrupt.id, approved=True)
            assert not result.usage.total_tokens
    if result.finish_reason == "max_steps":
        assert result.error_code == "exhausted"
    # This probe compares native runtime stop reasons across bindings.
    reason = result._runtime_reason or result.finish_reason
    outcome = {"complete": result.text} if reason == "completed" else {"stop": reason}
    return dict(
        approvals=approvals,
        prompts=prompts,
        rubrics=rubrics,
        calls=calls,
        reviewed=reviewed,
        offered=offered,
        generations=generations,
        evidence=evidence,
        totalTokens=usage.total_tokens,
        cost=usage.cost,
        outcome=outcome,
        finishReason=reason,
        text=result.text,
    )


async def main():
    print(json.dumps([await replay(case) for case in json.load(sys.stdin)]))


asyncio.run(main())
