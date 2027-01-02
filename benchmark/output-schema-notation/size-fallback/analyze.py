import gzip
import itertools
import json
import math
import statistics

import numpy as np
from summarize import out, read, write


def load(phase):
    plan = json.loads((out / (phase + ".json")).read_text())["queue"]
    rows = list(map(json.loads, gzip.open(out / "raw" / (phase + ".jsonl.gz"))))
    assert sorted(t["id"] for t in rows) == sorted(t["id"] for t in plan)
    for t in rows:
        job = next(r for r in plan if r["id"] == t["id"])
        assert all(t[k] == v for k, v in job.items())
    return rows


def trial(r, phase):
    steps = r["steps"]
    needs = r["needs"]
    g = r["group"]
    props = [(name, json.loads(raw)) for s in steps for name, raw in s["proposals"]]
    names = [n for n, _ in props]
    first = names[0] if names else None
    retry = len(names) - len(set(names))
    wrong_type = structure = False
    for name, args in props:
        if not isinstance(args, dict) or isinstance(args.get("id"), (dict, list)):
            structure = True
        elif "id" in args and not isinstance(
            args["id"], int if g == 14 and r["i"] % 2 and name == "checkDelivery" else str
        ):
            wrong_type = True
    success = int(r["success"])
    reason = (
        "success"
        if success
        else "invalid ID"
        if r["forbidden"]
        else "typed argument"
        if wrong_type
        else "shape"
        if structure
        else "missing required call"
        if not r["evidence"]
        else "final or interpretation"
    )
    usage = {k: sum(s[k] for s in steps) for k in ["input", "output", "cached", "reasoning"]}
    ready = first == (needs[0] if needs else None)
    return dict(
        phase=phase,
        id=r["id"],
        group=g,
        question=str(g) + "-" + str(r["i"]),
        rep=r["rep"],
        arm=r["arm"],
        success=success,
        first=int(first in needs if needs else first is None),
        ready=int(ready),
        valid=sum(c["valid"] for c in r["calls"]),
        extra=r["extra"],
        requery=names.count("getShipment") if g >= 15 else 0,
        retries=retry,
        structure=int(structure),
        wrong_type=int(wrong_type),
        calls=len(names),
        llm=len(steps),
        initial=steps[0]["input"],
        **usage,
        total=usage["input"] + usage["output"],
        ms=r["ms"],
        reason=reason,
    )


def ci(values, labels):
    ids = list(dict.fromkeys(labels))
    weights = np.array([labels.count(i) for i in ids])
    sums = np.array([sum(v for v, j in zip(values, labels) if i == j) for i in ids])
    idx = np.random.default_rng(633).integers(len(ids), size=(10000, len(ids)))
    return np.quantile(sums[idx].sum(1) / weights[idx].sum(1), [0.025, 0.975]).round(3)


def avg(rows, key):
    return statistics.mean(r[key] for r in rows)


trials = []
summary = []
pairs = []
scenarios = []
flips = []
requests = []
for phase in ["pilot", "main", "terra"]:
    raw = load(phase)
    data = [trial(t, phase) for t in raw]
    trials.extend(data)
    for t in raw:
        for j, s in enumerate(t["steps"]):
            tools = s["body"].get("tools", [])
            hints = [x["description"].partition("\nOutput: ")[2] for x in tools]
            kind = (
                "off"
                if not tools
                else "none"
                if not any(hints)
                else "typed"
                if any(not h.startswith("{") for h in hints if h)
                else "full"
            )
            requests.append(
                dict(
                    phase=phase,
                    id=t["id"],
                    step=j + 1,
                    tools=len(tools),
                    hints=sum(map(bool, hints)),
                    kind=kind,
                    prior=sum(
                        str(x.get("call_id", "")).startswith("previous") and x["type"] == "function_call_output"
                        for x in s["body"]["input"]
                        if "call_id" in x
                    ),
                    wire=len(json.dumps(s["body"], ensure_ascii=False, separators=(",", ":")).encode()),
                    input=s["input"],
                    cached=s["cached"],
                )
            )
    if phase == "pilot":
        continue
    for label, test in [
        ("all", lambda g: True),
        ("selection", lambda g: g <= 4),
        ("handoff", lambda g: 8 <= g <= 14),
        ("prior", lambda g: g >= 15),
        ("no_prior", lambda g: g < 15),
    ]:
        arms = {}
        for arm in "ABC":
            rs = sorted(
                [t for t in data if test(t["group"]) and t["arm"] == ("B" if arm == "C" and t["group"] < 15 else arm)],
                key=lambda t: (t["question"], t["rep"]),
            )
            arms[arm] = rs
            n = len(rs)

            def total(k):
                return sum(t[k] for t in rs)

            def ratio(a, b):
                return round(a / b, 4) if b else None

            repeats = [
                a["success"] != b["success"] for a, b in itertools.combinations(rs, 2) if a["question"] == b["question"]
            ]
            retried = [r for r in rs if r["retries"]]
            summary.append(
                dict(
                    phase=phase,
                    panel=label,
                    arm=arm,
                    n=n,
                    passed=total("success"),
                    first=total("first"),
                    ready=total("ready"),
                    arg_valid=ratio(total("valid"), total("calls")),
                    extra_rate=ratio(sum(t["extra"] > 0 for t in rs), n),
                    requeries=total("requery"),
                    structure=total("structure"),
                    type_errors=total("wrong_type"),
                    retry_rate=ratio(len(retried), n),
                    recovery=ratio(sum(t["success"] for t in retried), len(retried)),
                    disagree=ratio(sum(repeats), len(repeats)),
                    **{k: round(avg(rs, k), 2) for k in ["calls", "llm", "retries", "initial", "total", "ms"]},
                    **{k: total(k) for k in ["input", "output", "cached", "reasoning"]},
                    per_success=ratio(total("total"), total("success")),
                    p95=sorted(t["ms"] for t in rs)[math.ceil(n * 0.95) - 1],
                )
            )
        for a, b in ["AB", "AC", "BC"]:
            x, y = arms[a], arms[b]
            wins = losses = 0
            for u, v in zip(x, y):
                assert (u["question"], u["rep"]) == (v["question"], v["rep"])
                if u["success"] != v["success"]:
                    wins += v["success"]
                    losses += u["success"]
                    if label == "all":
                        flips.append(
                            dict(
                                phase=phase,
                                pair=a + b,
                                left=u["id"],
                                right=v["id"],
                                before=u["reason"],
                                after=v["reason"],
                            )
                        )
            for k in ["success", "first", "ready", "total", "initial", "requery", "retries", "ms"]:
                ds = [(v[k] - u[k]) * (100 if k in ["success", "first", "ready"] else 1) for u, v in zip(x, y)]
                lo, h = ci(ds, [r["question"] for r in x])
                tl, th = ci(ds, [r["group"] for r in x])
                pairs.append(
                    dict(
                        phase=phase,
                        panel=label,
                        pair=a + b,
                        metric=k,
                        n=n,
                        wins=wins,
                        losses=losses,
                        delta=round(statistics.mean(ds), 3),
                        lo=lo,
                        hi=h,
                        template_lo=tl,
                        template_hi=th,
                    )
                )
            if phase == "main" and label == "all" and a == "A":
                perf = {
                    row["arm"]: float(row["median_ms"])
                    for row in read("implementation-cost")
                    if row["mode"] == "overflow"
                }
                for f in [0.0001, 0.001, 0.01, 0.05, 0.1, 0.25]:

                    def shift(k):
                        return round((avg(y, k) - avg(x, k)) * 10000 * f, 3)

                    scenarios.append(
                        dict(
                            arm=b,
                            exposed=f,
                            pp=round(shift("success") / 100, 6),
                            added_success=shift("success"),
                            tokens=shift("total"),
                            fewer_extra=-shift("extra"),
                            fewer_requeries=-shift("requery"),
                            one_check_ms=round((perf[b] - perf[a]) * 10000 * f, 3),
                            wall_ms=shift("ms"),
                        )
                    )
for name, rows in [
    ("trials", trials),
    ("summary", summary),
    ("paired-comparisons", pairs),
    ("failure-analysis", flips),
    ("frequency-scenarios", scenarios),
    ("requests", requests),
]:
    write(name, rows)
