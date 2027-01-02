import gzip
import json
from collections import Counter, defaultdict
from itertools import combinations

import numpy as np
import tiktoken
from offline import arms, compact, out, tasks, write

index = {t["key"]: t for t in tasks}
enc = tiktoken.get_encoding("o200k_base")


def tokens(x):
    return len(enc.encode_ordinary(x))


def mean(xs):
    x = [v for v in xs if v is not None]
    return round(float(np.mean(x)), 5) if x else None


def raw(name):
    p = out / "raw" / (name + ".jsonl")
    if p.exists():
        return list(map(json.loads, p.read_text().splitlines()))
    if p.with_suffix(".jsonl.gz").exists():
        return list(map(json.loads, gzip.open(p.with_suffix(".jsonl.gz"))))
    return []


def classify(t, proposal, expected, downstream):
    labels = set()
    if not isinstance(proposal, dict):
        return labels
    if set(proposal) - {"id"}:
        labels.add("S4")
    if "id" not in proposal:
        return labels
    value = proposal["id"]
    if isinstance(value, list):
        labels.add("S1")
    if isinstance(value, dict):
        labels.add("S5")
    if downstream and labels:
        labels.add("S7")
    if type(value) is not type(expected):
        if downstream:
            labels.add("T6")
        if str(value).lower() == str(expected).lower():
            if isinstance(value, bool) or isinstance(expected, bool):
                labels.add("T2")
            elif isinstance(value, (float, int)) or isinstance(expected, (float, int)):
                labels.add("T1")
    if (
        isinstance(expected, str)
        and expected.startswith("0")
        and expected.isdigit()
        and str(int(expected)) == str(value)
    ):
        labels.update(["T3", "T7"])
    return labels


def trial(r, infra):
    t = index[r["key"]]
    steps = r["steps"]
    needs = t["needs"]
    answer = (r.get("answer") or "").strip()
    defs = {d["name"]: d for d in t["defs"]}
    seen = set()
    labels = set()
    proof = []
    names = []
    valid = retry = retry_tokens = 0
    handoff = None
    premature = False
    invalid = 0
    for j, s in enumerate(steps, 1):
        repeated = False
        for name, arg in s["proposals"]:
            names.append(name)
            if name in seen:
                repeated = True
                retry += 1
            seen.add(name)
            try:
                x = json.loads(arg)
            except ValueError:
                x = None
            expected = defs.get(name, {}).get("input", t["id"])
            correct = (
                name in defs and t["kind"] != "missing" and x == {"id": expected} and type(x["id"]) is type(expected)
            )
            valid += correct
            if not isinstance(x, dict) or set(x) != {"id"} or type(x["id"]) is not type(expected):
                invalid += 1
            downstream = name == "resolve" and any(
                c["step"] < j and c["name"] == needs[0] and c["valid"] for c in r["calls"]
            )
            if name == "resolve":
                premature |= not downstream
                if downstream:
                    handoff = bool(handoff or correct)
            marks = classify(t, x, expected, downstream)
            if marks:
                labels.update(marks)
                proof.append([j, name, arg, expected, sorted(marks)])
        if repeated:
            retry_tokens += s["input"] + s["output"]
    if r["evidence"] and not r["exact"] and t.get("group") in [6, 7, 12]:
        states = {6: ["なし", "未取得"], 7: ["未確定", "未取得", "0", "空"], 12: ["未確定", "0"]}[t["group"]]
        if answer in states and t["expected"] in states:
            labels.add("S6")
            if t["group"] == 7 and {answer, t["expected"]} == {"未確定", "未取得"}:
                labels.add("T4")
            proof.append(["state", answer, t["expected"]])
    first = names[0] in needs if names else not needs
    exact = r["exact"]
    success = r["success"]
    assert success == (exact and r["evidence"] and not r["forbidden"])
    question = answer.endswith(("?", "？", "ください", "ください。"))
    failures = []
    if not success:
        if not first or not r["evidence"]:
            failures.append("selection_or_missing_read")
        if valid < len(names):
            failures.append("argument")
        if invalid:
            failures.append("invalid_input_shape")
        if t["clarify"] and not exact:
            failures.append("missed_clarification")
        elif question and not t["clarify"]:
            failures.append("question_proxy")
        if r.get("error"):
            failures.append(r["error"])
        if not exact:
            failures.append("final")
        if not labels:
            failures.append("unknown")
    initial = steps[0]["first"]

    def usage(k):
        return sum(s[k] for s in steps) if all(s.get(k) is not None for s in steps) else None

    tool_list = initial.get("tools", [])
    result = dict(
        id=r["id"],
        exp=t["exp"],
        key=t["key"],
        cluster=t["cluster"],
        rep=r["rep"],
        arm=r["arm"],
        kind=t["kind"],
        tools=t["tools"],
        depth=t["depth"],
        width=t["width"],
        nullable=int(t["nullable"]),
        structural=int(t["array"] or t["optional"] or t["depth"] > 1),
        typed=int(t["typed"]),
        success=int(success),
        first_success=int(success and not retry),
        selection=int(first),
        plan=int(first and not premature),
        interpretation=int(exact) if r["evidence"] and needs and "resolve" not in needs else None,
        handoff=int(bool(handoff))
        if "resolve" in needs and any(c["name"] == needs[0] and c["valid"] for c in r["calls"])
        else None,
        exact=int(exact),
        arguments=valid / len(names) if names else None,
        unnecessary=int(bool(r["extra"])),
        clarification=int(exact) if t["clarify"] else None,
        unneeded_question=int(question) if not t["clarify"] else None,
        structure=int(any(x.startswith("S") for x in labels)),
        array_error=int(bool(labels & {"S1", "S2", "S8"})),
        optional_error=int("S3" in labels),
        type_error=int(any(x.startswith("T") for x in labels)),
        labels=" ".join(sorted(labels)),
        proof=compact(proof),
        failure=" ".join(failures),
        calls=len(r["calls"]),
        proposals=len(names),
        llm=len(steps),
        retries=retry,
        retry=int(retry > 0),
        recovery=int(success) if retry else None,
        infra=infra[r["id"]],
        retry_tokens=retry_tokens,
        hint=sum(tokens(d["hints"][r["arm"]]) for d in t["defs"]),
        definition=tokens(compact(tool_list)),
        initial=steps[0]["input"],
        input=usage("input"),
        output=usage("output"),
        cached=usage("cached"),
        reasoning=usage("reasoning"),
        total=usage("input") + usage("output"),
        first_text_ms=next((s["ms"] for s in steps if not s["proposals"]), None),
        ms=r["ms"],
        expected=t["expected"],
        answer=answer,
    )
    return result


def groups(rows):
    yield "all", rows
    for a, b in ["AB", "BC", "CE", "ED"]:
        yield (
            "changed-" + a + b,
            [r for r in rows if any(d["hints"][a] != d["hints"][b] for d in index[r["key"]]["defs"])],
        )
    yield "handoffs", [r for r in rows if "resolve" in index[r["key"]]["needs"]]
    for exp in range(1, 6):
        g = [r for r in rows if r["exp"] == exp]
        if not g:
            continue
        yield str(exp), g
        if exp == 3:
            yield "3-nonnullable", [r for r in g if not r["nullable"]]
            yield "3-control", [r for r in g if not r["typed"]]
        if exp == 4:
            for n in (4, 8, 16):
                for near in (False, True):
                    yield f"4-{n}-{near}", [r for r in g if r["tools"] == n and index[r["key"]]["near"] == near]
        if exp == 5:
            for h in (0, 1, 4, "live"):
                yield f"5-{h}", [r for r in g if index[r["key"]]["history"] == h]
    for k in ("kind", "depth", "width"):
        for v in sorted(set(r[k] for r in rows)):
            yield f"{k}-{v}", [r for r in rows if r[k] == v]


def pairs(group, rows):
    blocks = defaultdict(dict)
    for r in rows:
        blocks[r["key"], r["rep"]][r["arm"]] = r
    complete = [b for b in blocks.values() if len(b) == 5]
    if not complete:
        return
    clusters = sorted(set(b["A"]["cluster"] for b in complete))
    n = len(clusters)
    weights = np.random.default_rng(42).multinomial(n, [1 / n] * n, size=10000)
    keys = [
        "success",
        "first_success",
        "total",
        "structure",
        "type_error",
        "retry",
        "array_error",
        "optional_error",
        "selection",
        "plan",
        "unnecessary",
        "retry_tokens",
        "hint",
        "definition",
        "calls",
    ]
    data = np.zeros((n, 1 + len(keys) * 5))
    for b in complete:
        data[clusters.index(b["A"]["cluster"])] += np.array([1] + [b[a][k] for a in arms for k in keys])
    samples = np.vstack([data.sum(axis=0), weights @ data])
    stats = (samples[:, 1:] / samples[:, 0, None]).reshape(-1, 5, len(keys))
    for a, b in combinations(arms, 2):
        if a + b == "DE":
            a, b = b, a
        values = Counter((r[a]["success"], r[b]["success"]) for r in complete)
        diff = [r for r in complete if r[a]["success"] != r[b]["success"]]
        result = dict(
            group=group,
            pair=a + b,
            primary=int(a + b in ("AB", "BC", "CE", "ED")),
            blocks=len(complete),
            clusters=n,
            both=values[1, 1],
            neither=values[0, 0],
            gain=values[0, 1],
            loss=values[1, 0],
            flips=len(diff),
            unique=len(set(r[a]["key"] for r in diff)),
        )
        for k in ["success", "structure", "type_error"]:
            for direction in [0, 1]:
                result[k + "_to_" + str(direction)] = " ".join(
                    r[a]["key"] + "/" + str(r[a]["rep"])
                    for r in complete
                    if r[a][k] != r[b][k] and r[b][k] == direction
                )
        left, right = stats[:, arms.index(a)], stats[:, arms.index(b)]
        for k, v in zip(keys + ["saving"], list((right - left).T) + [1 - right[:, 2] / left[:, 2]]):
            result[k] = round(v[0], 6)
            for label, q in zip(["lo", "hi", "adj_lo", "adj_hi"], np.quantile(v[1:], [0.025, 0.975, 0.0025, 0.9975])):
                result[k + "_" + label] = round(q, 6) if n > 1 else None
        yield result


def analyze():
    interruptions = raw("main.interruptions")
    infra = Counter(r["id"] for r in interruptions if "attempt" in r)
    records = raw("main")
    schedule = json.load(open(out / "main.plan.json"))["queue"]
    rank = {key: i for i, key in enumerate(schedule)}
    records.sort(key=lambda r: rank[r["id"]])
    assert len({r["id"] for r in records}) == len(records)
    trials = [trial(r, infra) for r in records]
    write("trials", trials)
    summary = []
    paired = []
    usage = []
    errors = []
    failures = []
    for name, group in groups(trials):
        if not group:
            continue
        paired.extend(pairs(name, group))
        for arm in arms:
            g = [r for r in group if r["arm"] == arm]
            if not g:
                continue
            meta = dict(group=name, arm=arm, n=len(g), questions=len(set(r["key"] for r in g)))
            successes = sum(r["success"] for r in g)
            within = [x["success"] != y["success"] for x, y in combinations(g, 2) if x["key"] == y["key"]]
            record = dict(
                **meta,
                successes=successes,
                tokens_per_success=round(sum(r["total"] for r in g) / successes, 2) if successes else None,
                jitter=mean(within),
            )
            for k in list(g[0])[list(g[0]).index("success") : -2]:
                if k in ["labels", "proof", "failure"]:
                    continue
                vals = [r[k] for r in g if r[k] is not None]
                record[k] = mean(vals)
                if vals and k in [
                    "hint",
                    "definition",
                    "initial",
                    "input",
                    "output",
                    "cached",
                    "reasoning",
                    "total",
                    "retry_tokens",
                    "ms",
                    "first_text_ms",
                    "calls",
                    "llm",
                    "retries",
                ]:
                    usage.append(
                        dict(
                            **meta,
                            metric=k,
                            observed=len(vals),
                            mean=mean(vals),
                            median=np.median(vals),
                            p95=round(np.quantile(vals, 0.95), 3),
                        )
                    )
            summary.append(record)
            for k in ("S", "T"):
                for label in [k] + [k + str(i) for i in range(1, 9 if k == "S" else 8)]:

                    def has(r):
                        return any(x.startswith(k) if label == k else x == label for x in r["labels"].split())

                    flagged = [r for r in g if has(r)]
                    relevant = [r for r in g if r["structural" if k == "S" else "typed"]]
                    errors.append(
                        dict(
                            **meta,
                            label=label,
                            count=len(flagged),
                            rate=mean([has(r) for r in g]),
                            relevant=len(relevant),
                            conditional=mean([has(r) for r in relevant]),
                            failed=sum(1 - r["success"] for r in flagged),
                            recovered=sum(r["success"] and r["retry"] for r in flagged),
                        )
                    )
            for cause, count in Counter(x for r in g for x in r["failure"].split()).items():
                failures.append(dict(**meta, cause=cause, count=count))
    write("summary", summary)
    write("paired-comparisons", paired)
    write("token-usage", usage)
    write("failure-analysis", failures)
    for label, path in [("S", "structural"), ("T", "type")]:
        write(path + "-errors", [r for r in errors if r["label"].startswith(label)])
    write(
        "retry-analysis",
        [
            {
                k: r[k]
                for k in [
                    "group",
                    "arm",
                    "n",
                    "retries",
                    "retry",
                    "recovery",
                    "infra",
                    "retry_tokens",
                    "calls",
                    "llm",
                    "ms",
                ]
            }
            for r in summary
        ],
    )
    metadata = dict(
        base="ff82626b0221a40acb08dc16754576ac6681fc8b",
        start=min(r["started"] for r in records),
        last_start=max(r["started"] for r in records),
        planned=len(schedule),
        observed=len(records),
        models=sorted({s["model"] for r in records for s in r["steps"]}),
        provider="ChatGPT relay, Responses, low effort",
        temperature="default",
        seed=None,
        steps=5,
        workers=json.loads((out / "worker-change.json").read_text()) if (out / "worker-change.json").exists() else 4,
        transport_events=len(interruptions),
        usd=None,
        tokens=sum(r["total"] for r in trials),
    )
    (out / "metadata.json").write_text(json.dumps(metadata, indent=2) + "\n")


if __name__ == "__main__":
    analyze()
