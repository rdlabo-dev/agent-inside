"""Recheck the published paired estimates. Optional, with NumPy 2.3.5."""

import csv
import hashlib
import json
from pathlib import Path

import numpy as np

ROOT = Path(__file__).parent


def table(name):
    with (ROOT / name).open(encoding="utf-8") as file:
        return list(csv.DictReader(file))


def check(row, tasks, draws=4000, tail=0.025):
    split, panel = row["split"], row["set"]
    if panel != "all":
        key, label = panel.split("/", 1)
        tasks = [t for t in tasks if str(t[key]) == label]
    pairs = sorted({t["pair"] for t in tasks})
    positions = {key: index for index, key in enumerate(pairs)}
    group = np.repeat([positions[t["pair"]] for t in tasks], 3)
    seed = int(hashlib.sha256((split + panel).encode()).hexdigest()[:8], 16)
    draw = np.random.default_rng(seed).integers(len(pairs), size=(draws, len(pairs)), dtype=np.int32)

    # Sample whole pairs, including all repeated observations of each side in this slice.
    by_pair = [np.flatnonzero(group == i) for i in range(len(pairs))]
    index = np.full((len(pairs), max(map(len, by_pair))), -1)
    for i, ids in enumerate(by_pair):
        index[i, : len(ids)] = ids
    sample = index[draw].reshape(len(draw), -1)
    incomplete = np.any(sample < 0)

    def trials(arm):
        return np.array([r for t in tasks for r in t["arms"][arm]]).T

    def compare(fields, x, y=None, reduce=np.mean):
        def apply(v):
            block = v[sample]
            if incomplete:
                block[sample < 0] = np.nan
                return getattr(np, "nan" + reduce.__name__)(block, axis=1)
            return reduce(block, axis=1)

        point, draws = reduce(x), apply(x)
        if y is not None:
            point = point / reduce(y) - 1
            draws = draws / apply(y) - 1
        actual = 100 * np.array([point, *np.quantile(draws, [tail, 1 - tail])])
        expected = [float(row[k]) for k in fields]
        np.testing.assert_allclose(actual, expected, atol=0.00051, rtol=0)

    a, b = trials(row["arm"]), trials(row["ref"])
    compare(("pp", "lo", "hi"), a[0] - b[0])
    compare(("tokenPct", "tokLo", "tokHi"), a[4] + a[5], b[4] + b[5], np.sum)
    compare(("medianPct", "msLo", "msHi"), a[6], b[6], np.median)
    if row.get("d"):
        oracle = trials("B6")[0] - b[0]
        compare(("oracle", "oracleLo", "oracleHi"), oracle)
        compare(("d", "dLo", "dHi"), a[0] - b[0] - oracle / 2)


cells = {(r["split"], int(r["index"])): r for r in table("cells.csv")}
questions = {}
for line in (ROOT / "paired.jsonl").read_text(encoding="utf-8").splitlines():
    question = json.loads(line)
    if "cell" in question:
        cell = cells[question["split"], question["cell"]]
        for label in ("rows", "cols", "tools"):
            question[label] = cell[label]
    questions.setdefault(question["split"], []).append(question)

comparisons = table("comparisons.csv")
for row in comparisons:
    check(row, questions[row["split"]])
for row in table("nominal.csv"):
    check(row, questions[row["split"]], draws=40000)
adjusted = table("adjusted.csv")
for row in adjusted:
    check(row, questions[row["split"]], draws=40000, tail=0.05 / 24)
print("Verified", len(comparisons), "paired comparisons and", len(adjusted), "simultaneous comparisons")
