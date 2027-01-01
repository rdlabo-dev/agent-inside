"""Inspect the purpose comparison without a model or SDK. Print one row per original question and setting."""

import csv
import json
import re
import sys
from collections import Counter
from itertools import product
from pathlib import Path

DIR = Path(__file__).resolve().parent
SHAPES = ("stocktake", "dispatch", "blind", "screen", "stale", "none")


def number(note):
    match = re.fullmatch(r"(?:満箱は|全量を送るには)([0-9]+)箱(?:、残り[0-9]+本|必要)", note)
    if not match:
        raise ValueError(f"Unexpected note: {note}")
    return int(match[1])


def compare():
    cases = json.loads((DIR / "purpose.json").read_text())
    rows, seen = {}, set()
    with (DIR / "results/receipts.csv").open(newline="") as f:
        for item in csv.DictReader(f):
            if item["phase"] != "purpose":
                continue
            pair = item["id"], item["strategy"]
            key = (*pair, item["arm"], item["sdk"])
            assert key not in seen
            seen.add(key)
            observation = item["text"], item["outcome"]
            assert rows.setdefault(pair, observation) == observation
    assert seen == set(product([c["id"] for c in cases], SHAPES, ("main", "a", "b", "c", "d"), ("ts", "py")))
    for case in cases:
        label = case["want"] or ""
        row = {k: case[k] or "" for k in ("id", "question", "view")}
        row["items"] = json.dumps(case["items"], separators=(",", ":"))
        row["expected"] = label
        for strategy in SHAPES:
            text, outcome = rows[case["id"], strategy]
            if not label:
                check = "unwanted" if text else "quiet"
            elif not text:
                check = "missed"
            else:
                check = "correct" if text == label else "wrong"
            assert outcome == check
            row[strategy] = text
        if row["stale"] == label:
            row["effectOfSwap"] = "unchanged"
        else:
            row["effectOfSwap"] = "purpose" if number(label) == number(row["stale"]) else "purpose-and-count"
        yield row


if __name__ == "__main__":
    if not __debug__:
        raise RuntimeError("Use Python without -O")
    records = list(compare())
    writer = csv.DictWriter(sys.stdout, fieldnames=records[0].keys(), lineterminator="\n")
    writer.writeheader()
    writer.writerows(records)
    print(dict(Counter(r["effectOfSwap"] for r in records)), file=sys.stderr)
