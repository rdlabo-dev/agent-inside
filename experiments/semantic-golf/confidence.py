"""Summarize nested exact-edge selections after running validate.py --confidence."""

import csv
import sys
from collections import Counter
from pathlib import Path
from statistics import mean

from score import infer, metrics
from splits import fresh


def counts(row):
    return tuple(int(row[k]) for k in ("correct", "emitted", "gold"))


def minus(a, b):
    return tuple(i - j for i, j in zip(a, b))


def report(path):
    rows = {}
    with path.open() as f:
        for row in csv.DictReader(f):
            rows.setdefault(row["split"], {}).setdefault(int(row["stage"]), {})[
                row["language"]
            ] = counts(row)
    for name, table in rows.items():
        for stage, values in table.items():
            total = values["all"]
            languages = {l: r for l, r in values.items() if l != "all"}
            assert tuple(map(sum, zip(*languages.values()))) == total
            top = max(languages, key=lambda l: languages[l][2])
            macro = mean(t / g * 100 for t, p, g in languages.values() if g)
            print(
                name,
                stage,
                *metrics(*total)[:5],
                round(macro, 3),
                "excluding",
                top,
                *metrics(*minus(total, languages[top]))[:5]
            )
        for lo, hi in [(21, 22), (22, 23), (23, None)]:
            for lang, row in table[lo].items():
                t, p, g = minus(row, table[hi][lang]) if hi else row
                assert 0 <= t <= p
                if lang == "all":
                    print("band", lo, t, p - t, round(100 * t / p, 3) if p else None)


def audit():
    """Verify exact nesting, then count false heads without printing sentences."""
    errors = Counter()
    for lang, rows in fresh("unseen"):
        texts = [s for s, _ in rows]
        variants = (infer(n, texts) for n in (21, 22, 23))
        for (s, gold), *preds in zip(rows, *variants, strict=True):
            pool, primary, strong = (
                {e for e in p if e[0] == "quantity"} for p in preds
            )
            assert strong <= primary <= pool
            for _, _, _, c, d in primary - gold:
                errors[lang, s.encode()[c:d].decode()] += 1
    print(errors)


if __name__ == "__main__":
    report(Path("confidence.csv"))
    if "--audit" in sys.argv:
        audit()
