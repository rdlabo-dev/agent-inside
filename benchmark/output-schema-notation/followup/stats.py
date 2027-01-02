import csv
import gzip
import json
import re
from collections import defaultdict
from pathlib import Path

import numpy as np

out = Path("results")


def write(name, rows):
    rows = list(rows)
    with (out / (name + ".csv")).open("w", newline="") as f:
        w = csv.DictWriter(f, list(dict.fromkeys(k for row in rows for k in row)), lineterminator="\n")
        w.writeheader()
        w.writerows(rows)


def group(rows, key):
    groups = defaultdict(list)
    for r in rows:
        groups[key(r)].append(r)
    return groups


def avg(g, k):
    return round(sum(x[k] for x in g) / len(g), 6) if g else None


def interval(values, keys, m=1):
    # Retain complete paired blocks and their original frequencies.
    ids = np.unique(keys, return_inverse=True)[1]
    counts = np.bincount(ids)
    sums = np.bincount(ids, weights=values)
    n = len(counts)
    if n < 2:
        return [None] * 4
    weights = np.random.default_rng(42).multinomial(n, [1 / n] * n, size=10000)
    return (
        np.quantile((weights @ sums) / (weights @ counts), [0.025, 0.975, 0.025 / m, 1 - 0.025 / m]).round(5).tolist()
    )


def relaxed(t, a):
    a = (a or "").strip()
    if t.get("group") == 4:
        a = re.sub(r",\s+", ",", a)
    if t.get("group") in (1, 2, 3, 9, 12, 13) or (t["exp"] == 1 and "整数" in t["question"]):
        if re.fullmatch(r"[+-]?(?:0|[1-9]\d*)(?:\.0+)?", a):
            a = str(int(a.split(".")[0]))
    return a == t["expected"]


def archive(path):
    with gzip.open(path) as f:
        return list(map(json.loads, f))


def check_ids(rows, plan):
    ids = [r["id"] for r in rows]
    if not plan or len(ids) != len(set(ids)) or sorted(ids) != sorted(plan):
        raise ValueError("Missing, duplicate or unscheduled trials")


def old():
    tasks = {t["key"]: t for t in json.load(gzip.open("../results/tasks.json.gz"))}
    rows = list(csv.DictReader(open("../results/trials.csv")))
    records = archive("../results/raw/main.jsonl.gz")
    plan = json.loads(Path("../results/main.plan.json").read_text())["queue"]
    check_ids(records, plan)
    check_ids(rows, plan)
    raw = {x["id"]: x for x in records}
    for row in rows:
        r = raw[row["id"]]
        t = tasks[r["key"]]
        assert int(row["success"]) == r["success"]
        seen = set()
        extra = set()
        for c in r["calls"]:
            if not c["valid"]:
                continue
            if c["name"] in seen or c["name"] not in r["needs"]:
                extra.add(c["step"])
            seen.add(c["name"])
        row.update(
            template=r["kind"],
            first=int(row["selection"]),
            ok=int(r["success"]),
            soft=int(relaxed(t, r.get("answer")) and r["evidence"] and not r["forbidden"]),
            reached=int(r["evidence"]),
            any_needed=int(bool(seen.intersection(r["needs"]))),
            extra_tokens=sum(s["input"] + s["output"] for i, s in enumerate(r["steps"], 1) if i in extra),
            total=int(row["total"]),
            catalog=json.dumps(
                [(d["name"], d["description"], d["schema"], d.get("inputType")) for d in t["defs"]], sort_keys=True
            ),
        )
    summary = []
    for a, g in group(rows, lambda x: x["arm"]).items():
        good = [r for r in g if r["first"]]
        bad = [r for r in g if not r["first"]]
        reached = [r for r in g if raw[r["id"]]["needs"]]
        summary.append(
            dict(
                arm=a,
                n=len(g),
                first=avg(g, "first"),
                success=avg(g, "ok"),
                soft=avg(g, "soft"),
                first_correct_n=len(good),
                success_if_correct=avg(good, "ok"),
                failure_if_correct=1 - avg(good, "ok"),
                recovery=avg(bad, "ok"),
                any_needed=avg(reached, "any_needed"),
                all_needed=avg(reached, "reached"),
                extra_step_tokens=sum(x["extra_tokens"] for x in g),
            )
        )
    write("old-selection", summary)
    blocks = [{x["arm"]: x for x in b} for b in group(rows, lambda x: (x["key"], x["rep"])).values()]
    flips = []
    for b in blocks:
        c, e = b["C"], b["E"]
        if c["ok"] == e["ok"]:
            continue
        lose, win = (c, e) if e["ok"] else (e, c)
        r = raw[lose["id"]]
        if lose["soft"]:
            cause = "format"
        elif not lose["first"] and win["first"]:
            cause = "first choice"
        elif any(x["name"] == "resolve" and not x["valid"] for x in r["calls"]):
            cause = "handoff"
        elif r["forbidden"] or "argument" in lose["failure"]:
            cause = "argument"
        elif lose["plan"] == "0" and lose["first"]:
            cause = "order"
        elif r["evidence"] and not r["exact"]:
            cause = "final or interpretation"
        else:
            cause = "unknown"
        flips.append(
            dict(
                key=c["key"],
                rep=c["rep"],
                direction="gain" if e["ok"] else "loss",
                cause=cause,
                C_first=c["first"],
                E_first=e["first"],
                C_answer=c["answer"],
                E_answer=e["answer"],
                expected=c["expected"],
            )
        )
    assert len(flips) == 159 and sum(r["direction"] == "gain" for r in flips) == 109
    write("old-flips", flips)
    templates = []
    for name, g in [("all", blocks), *group(blocks, lambda b: b["C"]["kind"]).items()]:
        differences = [100 * (b["E"]["ok"] - b["C"]["ok"]) for b in g]
        remaining = [100 * (b["E"]["ok"] - b["C"]["ok"]) for b in blocks if b["C"]["kind"] != name]
        templates.append(
            dict(
                template=name,
                n=len(g),
                **{a: np.mean([b[a]["ok"] for b in g]) for a in "ABCDE"},
                CE=np.mean(differences),
                gain=differences.count(100),
                loss=differences.count(-100),
                leave_out=np.mean(remaining) if name != "all" else None,
                question_ci=str(interval(differences, [b["C"]["cluster"] for b in g])[:2]),
                template_ci=str(interval(differences, [b["C"]["kind"] for b in g])[:2]),
            )
        )
    write("old-templates", templates)
    oracle = []
    for key in ["cluster", "catalog", "key"]:
        for metric in ["ok", "total", "hint"]:
            selected = []
            for g in group(rows, lambda r: r[key]).values():
                by = group(g, lambda r: r["arm"])
                best = min(
                    sorted(by), key=lambda a: sum(float(x[metric]) for x in by[a]) * (-1 if metric == "ok" else 1)
                )
                selected += by[best]
            oracle.append(
                dict(
                    unit=key, metric=metric, n=len(selected), success=avg(selected, "ok"), tokens=avg(selected, "total")
                )
            )

    def wide(schema, depth=1):
        if "items" in schema:
            return wide(schema["items"], depth)
        p = schema.get("properties", {})
        return (depth >= 2 and len(p) >= 8) or any(wide(x, depth + 1) for x in p.values())

    chosen = [b["D" if any(wide(d["schema"]) for d in tasks[b["A"]["key"]]["defs"]) else "E"] for b in blocks]
    oracle.append(
        dict(unit="catalog", metric="geometry", n=len(chosen), success=avg(chosen, "ok"), tokens=avg(chosen, "total"))
    )
    write("old-oracle", oracle)


if __name__ == "__main__":
    old()
