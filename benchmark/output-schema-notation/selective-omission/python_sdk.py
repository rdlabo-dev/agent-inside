import asyncio
import gzip
import hashlib
import json
import sys
from functools import lru_cache
from pathlib import Path
from types import SimpleNamespace as NS

from agent_inside import Agent, AgentError, memory_storage, providers, tool
from agent_inside._limits import compact_json

arm = sys.argv[1]


def read(file):
    return json.load(gzip.open(file + ".json.gz"))


def size(o):
    return len(compact_json(o).encode())


def digest(o):
    return hashlib.sha256(compact_json(o).encode()).hexdigest()


original = providers.check_request


def record(payload, **limits):
    log.append(payload)
    original(payload, **limits)


providers.check_request = record


async def chunks():
    yield NS(choices=[NS(delta=NS(content="OK", tool_calls=None), finish_reason="stop")], usage=None)


@lru_cache(maxsize=512)
def fn(name):
    def lookup() -> dict:
        return {"code": "X51"}

    lookup.__name__ = name
    lookup.__doc__ = "Fixture"
    return tool(enabled=True)(lookup)


async def run(c, pad=0, stream=False):
    global log
    seed = c.get("prior", False)
    seen = []
    defs = c["defs"]
    names = [d["name"] for d in defs]
    specs = {
        d["name"]: dict(
            description=(d.get("description") or "") + ("x" * pad if j == len(names) - 1 else ""),
            inputSchema=d.get("input", dict(type="object", properties={}, additionalProperties=False)),
            outputSchema=d["schema"],
        )
        for j, d in enumerate(defs)
    }

    class Adapter(Agent):
        def _spec(self, name, fn):
            return dict(specs[name])

    async def create(**payload):
        nonlocal seed
        seen.append(payload)
        if payload.get("stream"):
            return chunks()
        call = seed
        seed = False
        msg = NS(
            content=None if call else "OK", tool_calls=[NS(function=NS(name=source, arguments="{}"))] if call else []
        )
        return NS(choices=[NS(message=msg, finish_reason="tool_calls" if call else "stop")], usage=NS(total_tokens=1))

    model = providers.create_openai(NS(chat=NS(completions=NS(create=create))))("test")
    opts = {}
    log = []
    if seed:
        source = "getShipment" if c["panel"] == "catalog" else "lookup0"
        store = memory_storage()
        res = await Adapter(model, tools=[fn(source)]).run("Find code", storage=store)
        opts = dict(storage=store, thread_id=res.thread_id)
        log.clear()
        seen.clear()
    agent = Adapter(model, tools=list(map(fn, names)))
    error = ""
    q = c.get("question", "Check")
    try:
        await (agent.stream(q, **opts).result if stream else agent.run(q, **opts))
    except AgentError as e:
        error = e.limit_reason
        assert error == "request_size"
    assert len(seen) == int(not error) and len(log) <= 4
    start = log[1] if seed is False and c.get("prior") and len(log) > 1 else log[0]
    final = log[-1]
    savings = []
    drop = []
    for j, (a, b) in enumerate(zip(start["tools"], final["tools"], strict=True)):
        a, b = a["function"], b["function"]
        assert a["name"] == names[j] == b["name"] and a["parameters"] == b["parameters"]
        plain = specs[names[j]]["description"]
        if c["panel"] == "tau":
            assert json.loads(a["description"].rsplit("\nOutput: ", 1)[1]) == defs[j]["schema"]
        savings.append(size(a["description"]) - size(plain))
        if a["description"] != b["description"]:
            assert b["description"] == plain
            drop.append(j)
    assert size(start) - size(final) == sum(savings[j] for j in drop)
    if not error:
        assert size(final) <= 65536
        if arm == "D":
            assert sorted(sorted(range(len(savings)), key=lambda i: -savings[i])[: len(drop)]) == drop
            if drop:
                assert size(final) + min(savings[j] for j in drop) > 65536
    return dict(
        initial=size(log[0]),
        bytes=size(start),
        final=size(final),
        savings=savings,
        drop=drop,
        stop=error,
        checks=list(map(size, log)),
        hash=digest(final),
        prior=start is not log[0],
    )


async def main():
    data = read("results/raw/cases")
    shared = {(c["panel"], c["key"]): c for c in read("fixtures/shared")}
    ts = read("results/raw/rows")
    rows = []
    for case in data:
        key = case["panel"], case["key"]
        if key not in shared:
            continue
        c = shared[key]
        r = await run(c, case["pad"], case["stream"])
        match = ts[2 * case["id"] + 1]
        assert r["savings"] == match["savings"], key
        if arm == "D" and match["bytes"] > 65536:
            from agent_inside._limits import _drop

            specs = {d["name"]: dict(outputSchema=d["schema"], description=d["description"]) for d in c["defs"]}
            predicted = _drop(specs, match["bytes"])
            assert [j for j, k in enumerate(specs) if k in predicted and r["savings"][j]] == match["drop"], key
        rows.append(dict(id=case["id"], arm=arm, **r))
    for stream in [False, True]:
        c = shared["shapes", "equal-32"]
        base = await run(c, 0, stream)
        for n in [65535, 65536, 65537, 65664, 66048, 66560, 67584, 69632, 73728, 81920, 98304, 131072]:
            r = await run(c, n - base["initial"], stream)
            assert r["initial"] == n
            rows.append(dict(id=f"local-{n}-{stream}", arm=arm, **r))
    Path("results/raw/python-" + arm + ".json.gz").write_bytes(gzip.compress(compact_json(rows).encode(), mtime=0))
    print(arm, len(rows))


if __name__ == "__main__":
    asyncio.run(main())
