import asyncio
import csv
import gzip
import json
import sys
from types import SimpleNamespace as NS
from typing import Annotated

from agent_inside import Agent, AgentError, memory_storage, providers, tool
from agent_inside._limits import compact_json
from agent_inside._turn import Turn
from pydantic import WithJsonSchema

arm = sys.argv[1]
check = providers.check_request


def capture(payload, **limits):
    log.append(len(compact_json(payload).encode()))
    check(payload, **limits)


providers.check_request = capture


async def chunks():
    yield NS(choices=[NS(delta=NS(content="OK", tool_calls=None), finish_reason="stop")], usage=None)


async def run(a):
    global log
    log = []
    seen = []
    seed = a.get("prior", False)

    async def create(**payload):
        nonlocal seed
        seen.append(payload)
        if payload.get("stream"):
            return chunks()
        call = seed
        seed = False
        msg = NS(
            content=None if call else "OK", tool_calls=[NS(function=NS(name="lookup0", arguments="{}"))] if call else []
        )
        return NS(choices=[NS(message=msg, finish_reason="tool_calls" if call else "stop")], usage=NS(total_tokens=1))

    model = providers.create_openai(NS(chat=NS(completions=NS(create=create))))("test")

    def fn(j, s):
        def lookup() -> Annotated[dict, WithJsonSchema(s)]:
            return {"code": "X51"}

        lookup.__name__ = "lookup" + str(j)
        lookup.__doc__ = "Find transaction." + ("x" * a.get("pad", 0) if j == len(schemas) - 1 else "")
        return tool(enabled=True)(lookup)

    tools = [fn(j, s) for j, s in enumerate(schemas)]
    opts = {}
    if seed:
        store = memory_storage()
        res = await Agent(model, tools=tools[:1]).run("Find code", storage=store)
        opts = dict(storage=store, thread_id=res.thread_id)
        log.clear()
        seen.clear()
    agent = Agent(model, tools=tools)
    err = ""
    q = "x" * a.get("q", 5)
    try:
        await (agent.stream(q, **opts).result if a.get("stream") else agent.run(q, **opts))
    except AgentError as e:
        err = e.limit_reason
        assert err == "request_size"
    hints = [f["function"]["description"].partition("\nOutput: ")[2] for f in seen[0]["tools"]] if seen else []
    assert len(seen) <= 1 and len(log) <= 5
    reads = sum(m.get("tool_call_id", "").startswith("previous") for m in seen[0]["messages"]) if seen else 0
    return [log[0] if log else 0, log[-1] if seen else 0, len(log), err, sum(bool(h) for h in hints), reads], hints


async def main():
    global schemas
    rows = json.load(gzip.open("results/raw/offline.json.gz"))
    with open("results/python-" + arm + ".csv", "w") as out:
        w = csv.writer(out, lineterminator="\n")
        w.writerow("case,arm,stream,initial,final,checks,stop,hints,reads,same_hints,semantic".split(","))
        for r in rows:
            if r["arm"] != arm or not r["name"].startswith(("pad", "grid", "question")):
                continue
            a = r["args"]
            if not r["log"]:
                continue
            schemas = list(map(json.loads, r["log"][0]["hints"]))
            for stream in [False, True]:
                stats, h = await run(dict(a, stream=stream))
                other = r["log"][-1]["hints"] if r["sends"] else []

                def values(v):
                    return [json.loads(d) if d.startswith("{") and d.endswith("}") else d for d in v]

                w.writerow([r["name"], arm, int(stream), *stats, int(h == other), int(values(h) == values(other))])
        for n in [65535, 65536, 65537]:
            schemas = [{"type": "string"}] * 16
            for stream in [False, True]:
                start, _ = await run(dict(stream=stream))
                row, h = await run(dict(stream=stream, pad=n - start[0]))
                assert row[0] == n
                w.writerow(["local" + str(n), arm, int(stream), *row, "NA", "NA"])
        schemas = [{"type": "object", "properties": {"code": {"type": "string"}}, "required": ["code"]}] * 16
        for stream in [False, True]:
            start, _ = await run(dict(stream=stream, prior=True))
            row, h = await run(dict(stream=stream, prior=True, pad=66000 - start[0]))
            assert row[0] == 66000 and row[5] == int(arm == "C")
            w.writerow(["prior66000", arm, int(stream), *row, "NA", "NA"])
    assert Turn.limit_reason(1, 100, 2, 2) == "token_budget"


asyncio.run(main())
