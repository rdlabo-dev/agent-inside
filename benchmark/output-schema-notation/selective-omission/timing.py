import asyncio
import csv
import gzip
import json
import math
import os
import statistics
import subprocess
import sys
import time
from pathlib import Path


def worker():
    import resource
    import tracemalloc
    from types import SimpleNamespace as NS

    from agent_inside import Agent, AgentError, AgentHooks, AgentPlugin, providers, tool

    async def create(**payload):
        counts["calls"] += 1
        return NS(choices=[NS(message=NS(content="OK", tool_calls=[]), finish_reason="stop")], usage=NS(total_tokens=1))

    def before(_):
        counts["plugins"] += 1

    def fn(name):
        def lookup() -> dict:
            return {}

        lookup.__name__ = name
        lookup.__doc__ = "Details"
        return tool(enabled=True)(lookup)

    class Local(Agent):
        def _spec(self, name, fn):
            counts["schema"] += 1
            return dict(specs[name])

    async def run():
        try:
            await agent.run("Check")
        except AgentError as e:
            assert e.limit_reason == "request_size"
            counts["stop"] = e.limit_reason

    loop = asyncio.new_event_loop()
    for line in sys.stdin:
        case = json.loads(line)
        if case:
            counts = dict(json=0, payload=0, schema=0, calls=0, plugins=0, stop="")
            specs = {
                d["name"]: dict(
                    description=d["description"],
                    inputSchema=dict(type="object", properties={}, additionalProperties=False),
                    outputSchema=d["schema"],
                )
                for d in case["defs"]
            }
            model = providers.create_openai(NS(chat=NS(completions=NS(create=create))))("test")
            agent = Local(
                model,
                tools=list(map(fn, specs)),
                plugins=[AgentPlugin(id="observer", hooks=AgentHooks(before_generate=before))],
            )
            original = json.dumps
            sizes = []

            def dump(x, *args, **kw):
                text = original(x, *args, **kw)
                counts["json"] += 1
                if isinstance(x, dict) and "messages" in x and "model" in x:
                    sizes.append(len(text.encode()))
                return text

            json.dumps = dump
            loop.run_until_complete(run())
            if case["target"]:
                specs[next(reversed(specs))]["description"] += "x" * (case["target"] - sizes[0])
            sizes.clear()
            counts = dict(json=0, payload=0, schema=0, calls=0, plugins=0, stop="")
            loop.run_until_complete(run())
            json.dumps = original
            counts["payload"] = len(sizes)
            if case["target"]:
                assert sizes[0] == case["target"]
            tracemalloc.start()
            saved = counts.copy()
            loop.run_until_complete(run())
            saved["heap"] = tracemalloc.get_traced_memory()[1]
            tracemalloc.stop()
            print(json.dumps(saved), flush=True)
        else:
            start = time.perf_counter_ns()
            loop.run_until_complete(run())
            ms = (time.perf_counter_ns() - start) / 1e6
            print(json.dumps([ms, resource.getrusage(resource.RUSAGE_SELF).ru_maxrss]), flush=True)


def parent():
    rows = []
    for lang in ["ts", "py"]:
        workers = {}
        try:
            for arm in "AD":
                cmd = (
                    ["node", "--expose-gc", "time.mjs", arm]
                    if lang == "ts"
                    else [sys.executable, "timing.py", "worker"]
                )
                workers[arm] = subprocess.Popen(
                    cmd,
                    stdin=subprocess.PIPE,
                    stdout=subprocess.PIPE,
                    text=True,
                    env=dict(os.environ, TIMING="1", PERF="1", PYTHONPATH="../../../dist/" + arm),
                )

            def send(arm, value):
                p = workers[arm]
                print(json.dumps(value), file=p.stdin, flush=True)
                return json.loads(p.stdout.readline())

            for n, extra in [(n, None) for n in (4, 16, 32, 64)] + [(32, e) for e in (-1, 1, 1024, 8192, 32768, 65536)]:
                defs = [
                    dict(
                        name="lookup" + str(i),
                        description="Read",
                        schema=dict(type="string", description="x" * (1100 if extra else 220)),
                    )
                    for i in range(n)
                ]
                case = dict(plugin=True, defs=defs, target=None if extra is None else 65536 + extra)
                counts = {a: send(a, case) for a in workers}
                if not extra or extra < 0:
                    for k in ("json", "payload", "schema", "plugins", "calls"):
                        assert counts["A"][k] == counts["D"][k]
                results = {a: [] for a in workers}
                for i in range(150):
                    for a in "AD" if i % 2 == 0 else "DA":
                        sample = send(a, None)
                        if i >= 30:
                            results[a].append(sample)
                for a, data in results.items():
                    t = sorted(x[0] for x in data)
                    rows.append(
                        dict(
                            lang=lang,
                            arm=a,
                            tools=n,
                            excess=extra,
                            mean=statistics.mean(t),
                            **{"p" + str(p): t[math.ceil(len(t) * p / 100) - 1] for p in [50, 95, 99]},
                            peak=max(x[1] for x in data),
                            **counts[a],
                            samples=data,
                        )
                    )
                print(lang, n, extra, flush=True)
        finally:
            for p in workers.values():
                p.stdin.close()
                p.wait()
    Path("results/raw/timing.json.gz").write_bytes(gzip.compress(json.dumps(rows).encode(), mtime=0))
    with open("results/performance.csv", "w") as f:
        for row in rows:
            del row["samples"]
        w = csv.DictWriter(f, fieldnames=rows[0], lineterminator="\n")
        w.writeheader()
        w.writerows(rows)


if len(sys.argv) > 1:
    worker()
else:
    parent()
