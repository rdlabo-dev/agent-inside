"""Supplementary diagnostics on matched exposures and replication."""

import csv

from analysis import avg, group, inference, load, sets, write


def matched(rows):
    for phase, pairs in [("2", ["AI", "IJ", "IK", "JE", "IE", "CE"]), ("nullable", [("E", "noNull")])]:
        g = [r for r in rows if r["phase"] == phase]
        blocks = [{r["arm"]: r for r in v} for v in group(g, lambda r: r["key"]).values()]
        for a, b in pairs:
            changed = [t for t in blocks if t[a]["id"] != t[b]["id"]]
            yield inference(phase, a + "->" + b, changed, {a: -1, b: 1}, len(pairs))


def stability(rows):
    old = list(csv.DictReader(open("../results/trials.csv")))
    for arm in "ABCDE":
        recent = [x for x in rows if x["phase"] == "2" and x["arm"] == arm]
        original = [
            r
            for r in old
            if r["arm"] == arm and r["rep"] == "1" and r["exp"] in ("1", "2", "3") and r["nullable"] == "0"
        ]
        assert {r["key"] for r in recent} == {r["key"] for r in original}
        yield dict(
            arm=arm,
            n=len(recent),
            original_success=sum(int(r["success"]) for r in original) / len(original),
            new_success=avg(recent, "success"),
            original_tokens=sum(int(r["total"]) for r in original) / len(original),
            new_tokens=avg(recent, "total"),
        )


def ranges(rows):
    import numpy as np

    for name, g in sets(rows):
        for arm, v in group(g, lambda r: r["arm"]).items():
            for metric in (
                "total",
                "initial",
                "input",
                "output",
                "reasoning",
                "cached",
                "ms",
                "definition",
                "all_definitions",
            ):
                values = [x[metric] for x in v if x[metric] is not None]
                if values:
                    yield dict(
                        group=name,
                        arm=arm,
                        metric=metric,
                        observations=len(values),
                        mean=np.mean(values),
                        median=np.median(values),
                        p95=np.quantile(values, 0.95),
                    )


if __name__ == "__main__":
    rows = list(load("main")) + list(load("repeat"))
    write("changed-only", matched(rows))
    write("stability", stability(rows))
    write("distribution", ranges(rows))
