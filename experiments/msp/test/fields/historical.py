"""Read-only aggregation of previous final-answer experiments. No requests."""

import csv
import json
import statistics
import sys
from pathlib import Path

base = Path(sys.argv[1])


def load(file):
    with file.open(encoding="utf-8") as f:
        return list(csv.DictReader(f))


def summary(rows, latency):
    totals = {key: sum(int(r[key]) for r in rows) for key in ["ok", "input", "output", "tokens"]}
    assert totals["input"] + totals["output"] == totals["tokens"]
    return {"n": len(rows), **totals, "medianMs": statistics.median(int(r[latency]) for r in rows)}


def modes(rows, key, latency):
    return {m: summary([r for r in rows if r[key] == m], latency) for m in sorted({r[key] for r in rows})}


price = [r for r in load(base / "natural-trials.csv") if r["exposure"] == "labeled"]
assert len(price) == 64
business = [r for r in load(base / "tasks-trials.csv") if r["exposure"] == "labeled"]
assert len(business) == 288
all_sets = {"price": modes(price, "mode", "ms"), "business": modes(business, "mode", "ms")}
observed = {}
for group in ["tasks", "natural"]:
    rows = load(base / "format" / f"{group}-trials.csv")
    all_sets[group + "LastOnly"] = modes(rows, "mode", "last_ms")
    rows = load(base / "automatic" / f"{group}-trials.csv")
    all_sets[group + "Auto"] = modes(rows, "method", "ms")
    for r in rows:
        k = r["id"]
        previous = observed.setdefault(k, int(r["input"]))
        assert previous == int(r["input"])
print(json.dumps({"results": all_sets, "inputByRequest": observed}, indent=2))
