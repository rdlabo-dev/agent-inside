"""Usage: python3 intervals.py [--pairwise] trials.csv ARM [ARM ARM] > intervals.csv

Resample entire pairs with both sides, three repeats and all arms together.
Success is candidate minus B0 in points, with the fixed denominator recounted
in every draw. Costs are percentage changes from B0 across all trials.
The optional pairwise diagnostic uses the earlier listed arm as the reference.
Positive success and negative costs favor the candidate. Undefined ratios are
omitted only for their metric and the number of valid draws is reported.
"""

import csv
import sys
from collections import defaultdict

import numpy as np

SEED = 6062026
DRAWS = 40_000
FAMILY = 3 * 3  # Three finalists by three outcomes, even when inspecting fewer arms.


def load(file, arms):
    trials = defaultdict(dict)
    members = defaultdict(set)
    repetitions = set()
    with open(file, newline="", encoding="utf-8") as f:
        for row in csv.DictReader(f):
            arm = row["arm"]
            if arm not in arms:
                continue
            pair, uid, rep = row["pair"], row["uid"], int(row["rep"])
            block = trials[pair, uid, rep]
            if arm in block:
                raise ValueError("Duplicate trial")
            members[pair].add(uid)
            repetitions.add(rep)
            ok, fixed = int(row["ok"]), int(row["fixed"])
            tokens, ms = int(row["tokens"]), float(row["ms"])
            if ok not in (0, 1) or fixed not in (0, 1) or tokens < 0 or ms < 0 or not np.isfinite(ms):
                raise ValueError("Invalid trial measurements")
            block[arm] = (ok * fixed, fixed, tokens, ms)
    if (
        not members
        or len(repetitions) != 3
        or any(len(m) != 2 for m in members.values())
        or len(trials) != len(members) * 6
        or any(len(b) != len(arms) for b in trials.values())
    ):
        raise ValueError("Each pair needs two questions, three repetitions and every requested arm")
    data = np.array([[trials[k][a] for k in sorted(trials)] for a in arms]).reshape(len(arms), -1, 6, 4)
    if np.any(data[:, :, :, 1] != data[0, :, :, 1]):
        raise ValueError("Fixed-response membership differs across arms")
    return data


def measures(trials, indices):
    # Row zero is the observed sample. Batch the median to bound temporary space.
    totals = trials[:, :, :3].sum(axis=1)
    medians = np.empty(len(indices))
    sums = np.empty((len(indices), 3))
    for start in range(0, len(indices), 1000):
        part = slice(start, start + 1000)
        selected = indices[part]
        sums[part] = totals[selected].sum(axis=1)
        ms = trials[:, :, 3][selected].reshape(len(selected), -1)
        medians[part] = np.median(ms, axis=1)
    return sums[:, 0], sums[:, 1], sums[:, 2], medians


def main(file, *candidates, pairwise=False):
    arms = ("B0", *candidates)
    if not 1 <= len(candidates) <= 3 or len(set(arms)) != len(arms):
        raise ValueError("Provide one to three distinct candidates other than B0")
    if pairwise and len(candidates) < 2:
        raise ValueError("Pairwise comparisons require at least two candidates")
    data = load(file, arms)
    pairs = data.shape[1]
    rng = np.random.Generator(np.random.PCG64(SEED))
    draws = rng.integers(pairs, size=(DRAWS, pairs), dtype=np.int32)
    indices = np.vstack((np.arange(pairs, dtype=np.int32), draws))
    samples = [measures(arm, indices) for arm in data]
    out = csv.writer(sys.stdout, lineterminator="\n")
    out.writerow(
        [
            "arm",
            "ref",
            "metric",
            "better",
            "n",
            "estimate",
            "lo95",
            "hi95",
            "loSim",
            "hiSim",
            "discordant",
            "validDraws",
            "seed",
            "note",
        ]
    )
    tail = 0.05 / (2 * FAMILY)
    for j in range(1, len(arms)):
        for i in range(1, j) if pairwise else [0]:
            baseline, fixed, tokens, median = samples[i]
            wins, _, cost, time = samples[j]
            discordant = int(np.count_nonzero(data[j, :, :, 0] != data[i, :, :, 0]))
            for metric, delta, denominator in [
                ("success_pp", wins - baseline, fixed),
                ("tokens_pct", cost - tokens, tokens),
                ("median_ms_pct", time - median, median),
            ]:
                success = metric == "success_pp"
                n = int(fixed[0]) if success else pairs * 6
                estimate = 100 * delta[0] / denominator[0] if denominator[0] > 0 else ""
                usable = denominator[1:] > 0
                valid = 100 * delta[1:][usable] / denominator[1:][usable]
                limits = np.quantile(valid, [0.025, 0.975, tail, 1 - tail]) if len(valid) else [""] * 4
                note = "Zero discordant trials cannot establish non-inferiority." if success and not discordant else ""
                out.writerow(
                    [
                        arms[j],
                        arms[i],
                        metric,
                        "higher" if success else "lower",
                        n,
                        estimate,
                        *limits,
                        discordant if success else "",
                        len(valid),
                        SEED,
                        note,
                    ]
                )


if __name__ == "__main__":
    diagnostic = sys.argv[1:2] == ["--pairwise"]
    main(*sys.argv[2 if diagnostic else 1 :], pairwise=diagnostic)
