import csv
import gzip
import json
from functools import lru_cache
from pathlib import Path

import tiktoken

out = Path("results")


def read(name):
    return json.load(gzip.open(out / "raw" / (name + ".json.gz")))


def text(v):
    return json.dumps(v, ensure_ascii=False, separators=(",", ":"))


def save(name, rows):
    with open(out / (name + ".csv"), "w") as f:
        w = csv.DictWriter(f, fieldnames=rows[0], lineterminator="\n")
        w.writeheader()
        w.writerows(rows)


cases = read("cases")
old = list(map(json.loads, gzip.open("../size-fallback/results/raw/main.jsonl.gz")))
hints = list(csv.DictReader(open("../size-fallback/results/estimates.csv")))
prior = {(r["case"], r["arm"]): int(r["estimated_o200k"]) for r in hints if r["panel"] == "catalog"}
catalog = read("catalog")
wire = read("wire")
rows = []
turns = []
for model in ("o200k_base", "cl100k_base"):
    enc = tiktoken.get_encoding(model)

    @lru_cache(maxsize=10000)
    def count(t):
        return len(enc.encode_ordinary(t))

    for i in range(0, len(catalog), 2):
        a, b = catalog[i : i + 2]
        case = cases[a["id"]]
        k = case["key"]
        assert a["start"] == b["start"]
        need = case["needs"]
        current = count(text(a["after"]))
        d = count(text(b["after"]))
        full = count(text(a["start"]))
        costs = {
            t["name"]: count(text(t)) - count(text(base))
            for t, base in zip(b["after"]["tools"], a["after"]["tools"], strict=True)
        }
        kept = sum(costs[n] > 0 for n in need)
        req = sum(costs[n] for n in need)
        rows.append(
            dict(
                tokenizer=model,
                case=k,
                A=current,
                D1=d,
                full_after_reads=full,
                required=kept,
                required_delta=req,
                other_delta=d - current - req,
                added_per_required=(d - current) / kept if kept else "",
                B=prior[k, "B"] if model == "o200k_base" else "",
                C=prior[k, "C"] if model == "o200k_base" else "",
            )
        )
    for row in old:
        sums = dict(A=0, D=0, previous=0)
        for j, s in enumerate(row["steps"]):
            a, d = [v for v in wire if v["id"] == row["id"] and v["index"] == j]
            for key, body in [("A", a["body"]), ("D", d["body"]), ("previous", s["body"])]:
                sums[key] += count(text(body))
            defs = [t for t in d["body"]["tools"] if "\nOutput: " in t["description"]]
            turns.append(
                dict(
                    tokenizer=model,
                    id=row["id"],
                    step=j,
                    prior_arm=row["arm"],
                    previous=sums["previous"],
                    A=sums["A"],
                    D1=sums["D"],
                    retained=len(defs),
                    unused=sum(t["name"] not in d["used"] for t in defs),
                )
            )
save("token-estimates", rows)
save("turn-tokens", turns)
