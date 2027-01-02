import csv

from analysis import avg, group, inference, load, write
from stats import out


def detailed(rows):
    for phase, parameter, baseline, levels in [
        ("3", "desc", 0, [1, 2, 3]),
        ("4", "level", 0, [1, 2, 3, 4, 5]),
        ("7", "model", "gpt-6-luna", ["gpt-6.1-terra"]),
    ]:
        relevant = [r for r in rows if r["phase"] == phase and r["rep"] == 1]
        blocks = group(relevant, lambda r: (r["cluster"], r.get("natural")))
        for level in levels:
            paired = [{(r[parameter], r["arm"]): r for r in b} for b in blocks.values()]
            weights = {(level, "I"): 1, (level, "A"): -1, (baseline, "I"): -1, (baseline, "A"): 1}
            yield inference(phase, f"AI at {level} minus {baseline}", paired, weights, len(levels))
            if phase == "3":
                for arm in ["A", "I", "E", "D"]:
                    yield inference(
                        phase,
                        f"{arm} desc_{baseline} to desc_{level}",
                        paired,
                        {(baseline, arm): -1, (level, arm): 1},
                        12,
                    )
        if phase == "3":
            yield inference(phase, "verbal A3 to symbolic I2", paired, {(3, "A"): -1, (2, "I"): 1}, 1)
        if phase == "7":
            yield inference(phase, "Terra A to Luna I", paired, {("gpt-6.1-terra", "A"): -1, ("gpt-6-luna", "I"): 1}, 1)


if __name__ == "__main__":
    rows = list(load("main")) + list(load("repeat"))
    write("interactions", detailed(rows))
    costs = {r["id"]: int(r["tokens"]) for r in csv.DictReader((out / "hint-cost.csv").read_text().splitlines())}
    from analysis import sets

    data = []
    for tag, g in sets(rows):
        for a, v in group(g, lambda r: r["arm"]).items():
            data.append(
                dict(
                    group=tag,
                    arm=a,
                    n=len(v),
                    static_hint=sum(costs[x["id"]] for x in v) / len(v),
                    initial=avg(v, "initial"),
                    all_definitions=avg(v, "all_definitions"),
                    cached=avg([x for x in v if x["cached"] is not None], "cached"),
                )
            )
    write("tokens", data)
