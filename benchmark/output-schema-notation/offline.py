import csv
import gzip
import json
from collections import defaultdict
from pathlib import Path

import numpy as np
import tiktoken

out = Path("results")
arms = "ABCDE"
tasks = json.load(gzip.open(out / "tasks.json.gz"))


def write(name, rows):
    with (out / (name + ".csv")).open("w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0]), lineterminator="\n")
        w.writeheader()
        w.writerows(rows)


def compact(x):
    return json.dumps(x, ensure_ascii=False, separators=(",", ":"))


def audit():
    q = {r["key"]: r for r in csv.DictReader(open("../tool-descriptions/questions.csv"))}
    assert len(q) == 60
    for t in tasks[:60]:
        r = q[t["key"]]
        assert (r["question"], r["expected"], r["required_lookups"].split()) == (
            t["question"],
            t["expected"],
            t["needs"],
        )
    old = list(csv.DictReader(open("../tool-descriptions/trials.csv")))
    assert len({(r["arm"], r["key"], r["rep"]) for r in old}) == len(old) == 720
    rows = []
    for count in ["all", "4", "8", "16"]:
        for a in ["none", "names", "descriptions", "full"]:
            group = [r for r in old if r["arm"] == a and count in ["all", r["tools"]]]
            rows.append(
                dict(
                    count=count,
                    arm=a,
                    n=len(group),
                    success=sum(int(r["success"]) for r in group),
                    tokens=sum(int(r["tokens"]) for r in group),
                )
            )
    write("historical", rows)


def grid():
    with gzip.open(out / "schema-token-cost.csv.gz", "rt") as f:
        rows = list(csv.DictReader(f))
    summary = []
    for enc in ["o200k", "cl100k"]:
        counts = np.array([int(r[enc]) for r in rows]).reshape(-1, 6)
        args = rows[::6]
        for field in [
            "all",
            "depth",
            "width",
            "shared",
            "arrays",
            "nullable",
            "optional",
            "words",
            "long",
            "depth_width",
        ]:

            def value(r):
                if field == "depth_width":
                    return r["depth"] + "x" + r["width"]
                return r.get(field, "all")

            for v in sorted(set(map(value, args))):
                g = counts[[value(r) == v for r in args]]
                d, e = g[:, 3], g[:, 4]
                summary.append(
                    dict(
                        enc=enc,
                        field=field,
                        value=v,
                        n=len(g),
                        **dict(zip("ABCDEF", g.mean(axis=0).round(3))),
                        D_shorter=sum(d < e),
                        tie=sum(d == e),
                        E_shorter=sum(d > e),
                        oracle=np.minimum(d, e).mean().round(3),
                    )
                )
    write("grid", summary)
    write(
        "tool-scaling",
        [dict(tools=n, **{a: round(n * summary[0][a], 3) for a in "ABCDEF"}) for n in [1, 4, 8, 16, 32, 64]],
    )


def catalogs():
    rows = []
    for name in ["o200k_base", "cl100k_base"]:
        enc = tiktoken.get_encoding(name)

        def tokens(s):
            return len(enc.encode_ordinary(s))

        for t in tasks:
            values = defaultdict(int)
            for d in t["defs"]:
                costs = {a: tokens(s) for a, s in d["hints"].items()}
                for a, c in costs.items():
                    values[a] += c
                values["schema_oracle"] += min(costs["D"], costs["E"])
                values["full"] += tokens(compact(d["schema"]))
            rows.append(
                dict(
                    enc=name,
                    key=t["key"],
                    exp=t["exp"],
                    tools=t["tools"],
                    **values,
                    catalog_oracle=min(values["D"], values["E"]),
                )
            )
    write("catalogs", rows)


if __name__ == "__main__":
    audit()
    grid()
    catalogs()
