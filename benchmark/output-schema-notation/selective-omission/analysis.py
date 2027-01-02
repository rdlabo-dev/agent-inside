import csv
import gzip
import json
import statistics
from collections import defaultdict
from pathlib import Path

out = Path("results")


def load(s):
    return json.load(gzip.open(out / "raw" / (s + ".json.gz")))


def save(name, rows):
    with open(out / (name + ".csv"), "w") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0]), lineterminator="\n")
        w.writeheader()
        w.writerows(rows)


def split(rows, keys):
    groups = defaultdict(list)
    for r in rows:
        groups[tuple(r[k] for k in keys)].append(r)
    for k, g in groups.items():
        yield dict(zip(keys, k)), g


def diff(a, n, b, m):
    return round(100 * (a / n - b / m), 3) if n and m else ""


def ratio(a, b):
    return round(a / b, 6) if b else ""


cases = load("cases")
shared = json.load(gzip.open("fixtures/shared.json.gz"))
tools = {(c["panel"], c["key"]): [x["name"] for x in c["defs"]] for c in shared}
ts = load("rows")
maps = {
    "ts": {(r["id"], r["arm"]): r for r in ts},
    "py": {(r["id"], r["arm"]): r for a in "AD" for r in load("python-" + a)},
}
refs = json.load(gzip.open("fixtures/references.json.gz"))
detail = []
boundary = []
parity = []
ranking = []
tau = []
for lang, mp in maps.items():
    for (i, a), r in mp.items():
        if isinstance(i, str):
            boundary.append(
                dict(
                    sdk=lang,
                    key=i,
                    arm=a,
                    initial=r["initial"],
                    final=r["final"],
                    checks=len(r["checks"]),
                    drop=len(r["drop"]),
                    stop=r["stop"],
                )
            )
            continue
        c = cases[i]
        p = c["panel"]
        k = c["key"]
        base = mp[i, "A"]
        d = mp[i, "D"]
        assert base["stop"] == d["stop"]
        if lang == "py" and base["initial"] <= 65536:
            assert base["hash"] == d["hash"]
        if p in ("archived", "boundary", "shapes", "property"):
            boundary.append(
                dict(
                    sdk=lang,
                    key=str(i) + "-" + k,
                    arm=a,
                    initial=r["initial"],
                    final=r["final"],
                    checks=len(r["checks"]),
                    drop=len(r["drop"]),
                    stop=r["stop"],
                )
            )
        names = tools.get((p, k), ["read" + str(j) for j in range(len(r["savings"]))])
        available = {names[j] for j, x in enumerate(r["savings"]) if x}
        lost = [names[j] for j in r["drop"]]
        kept = available - set(lost) if not r["stop"] else set()
        req = set(c.get("needs") or []) & available
        first = set(c.get("first") or []) & req
        comp = set(c.get("distinguish") or [])
        if lang == "py":
            t = maps["ts"][i, a]
            parity.append(
                dict(
                    id=i,
                    panel=p,
                    key=k,
                    arm=a,
                    stream=int(c["stream"]),
                    ts=t["initial"],
                    py=r["initial"],
                    ts_final=t["final"],
                    py_final=r["final"],
                    ts_stop=t["stop"],
                    py_stop=r["stop"],
                    ts_drop=" ".join(names[j] for j in t["drop"]),
                    py_drop=" ".join(lost),
                    same_drop=int(t["drop"] == r["drop"]),
                    same_savings=int(t["savings"] == r["savings"]),
                    ts_req=len(req - {names[j] for j in t["drop"]}) if not t["stop"] else 0,
                    py_req=len(req & kept),
                )
            )
        if c["stream"]:
            continue
        panel = p
        if c["over"] is not None and p in ("base", "similar", "tau"):
            panel += str(c["over"])
        if p == "archived":
            panel = k.rstrip("0123456789") if k.startswith("question") else ("grid" if k.startswith("grid") else "pad")
        if p in ("tau", "base", "similar", "catalog", "archived", "shapes", "property", "boundary"):
            detail.append(
                dict(
                    sdk=lang,
                    panel=panel,
                    key=k,
                    id=i,
                    arm=a,
                    pressure=int(base["initial"] > 65536),
                    omitted=int(bool(base["drop"]) and not base["stop"]),
                    stop=int(bool(r["stop"])),
                    total=len(available),
                    kept=len(kept),
                    required=len(req),
                    retained=len(req & kept),
                    rescue_pool=len(req) if base["drop"] and not base["stop"] else 0,
                    rescued=len(req & kept) if base["drop"] and not base["stop"] else 0,
                    questions=int(bool(req)),
                    first=int(bool(first & kept)),
                    all=int(bool(req) and req <= kept),
                    any=int(bool(req & kept)),
                    distinguishable=int(bool(comp)),
                    both=int(bool(comp) and comp <= kept),
                    other=len(available - req) if req else 0,
                    other_kept=len(kept - req) if req else 0,
                    alternative=int(bool(c.get("alternative"))),
                    dropped=" ".join(lost),
                )
            )
        if p == "tau":
            paths = [path for path in refs[k.split("-")[1]] if path]
            assert all(set(path) <= available for path in paths)
            tau.append(
                dict(
                    sdk=lang,
                    cell=k,
                    over=c["over"] or 0,
                    arm=a,
                    tools=len(names),
                    kept=len(kept),
                    lost=" ".join(lost),
                    paths=len(paths),
                    complete=sum(set(path) <= kept for path in paths),
                    first=sum(path[0] in kept for path in paths),
                    distinct=sum(len(set(path)) for path in paths),
                    retained=sum(len(set(path) & kept) for path in paths),
                    predecessors=sum(len(path) - 1 for path in paths),
                    before_next=sum(n in kept for path in paths for n in path[:-1]),
                )
            )
        if p in ("bias", "ranks", "catalog") and a == "D":
            savings = r["savings"]
            ordered = sorted(range(len(names)), key=lambda j: -savings[j])
            for j, name in enumerate(names):
                if p != "ranks" and name not in req:
                    continue
                pos = ordered.index(j) + 1
                n = len(names)
                m = len(lost)
                rank = (
                    "max"
                    if pos == 1
                    else "min"
                    if pos == n
                    else "top10"
                    if pos / n <= 0.1
                    else "top25"
                    if pos / n <= 0.25
                    else "middle"
                    if pos / n <= 0.75
                    else "bottom25"
                )
                ranking.append(
                    dict(
                        sdk=lang,
                        panel=p,
                        id=i,
                        key=k,
                        over=c["over"],
                        tool=name,
                        position=j,
                        rank=pos,
                        band=rank,
                        ratio=round(savings[j] / statistics.mean(savings), 4),
                        saved=savings[j],
                        retained=int(name in kept),
                        other_drop=ratio(m - int(name in lost), n - 1),
                        random_expected=ratio(n - m, n),
                        all_random_fit=int(sum(sorted(savings)[:m]) >= r["bytes"] - 65536),
                    )
                )
save("boundary-tests", boundary)
save("sdk-parity", parity)
save("tau-coverage", tau)
save("schema-size-ranking", ranking)
save("hint-retention", detail)
summary = []
for keys, rs in split(detail, ["sdk", "panel", "arm"]):
    for scope in ["all", "pressure", "omitted"]:
        subset = [r for r in rs if scope == "all" or r[scope]]
        if not subset:
            continue
        sums = {k: sum(r[k] for r in subset) for k in list(rs[0])[7:-1]}
        q = sums["required"]
        n = sums["other"]
        summary.append(
            dict(
                **keys,
                scope=scope,
                count=len(subset),
                **sums,
                req_rate=ratio(sums["retained"], q),
                omission_gap_pp=diff(q - sums["retained"], q, n - sums["other_kept"], n),
            )
        )
save("summary", summary)
save("required-hint-retention", [r for r in summary if r["questions"]])
bias = []
for axis in ("band", "position", "ratio", "over"):
    for keys, g in split(ranking, ["sdk", "panel", axis]):
        if keys["panel"] == "catalog" and axis != "band":
            continue
        bias.append(
            dict(
                sdk=keys["sdk"],
                panel=keys["panel"],
                axis=axis,
                value=keys[axis],
                n=len(g),
                retained=sum(r["retained"] for r in g),
                other_drop=statistics.mean(r["other_drop"] for r in g),
                random_expected=statistics.mean(r["random_expected"] for r in g),
                not_guaranteed=sum(not r["all_random_fit"] for r in g),
            )
        )
save("omission-bias", bias)
turns = []
for keys, g in split(load("replay"), ["panel", "id", "arm"]):
    prior = set()
    for r in g:
        lost = set(r["dropped"])
        turns.append(
            dict(
                **keys,
                index=r["index"],
                initial=r["initial"],
                final=r["final"],
                rechecks=len(r["checks"]) - 1,
                reads=r["reads"],
                stop=int(r["final"] > 65536),
                kept=len(r["kept"]),
                dropped=" ".join(r["dropped"]),
                new=" ".join(sorted(lost - prior)),
                returned=" ".join(sorted(prior & set(r["kept"]))),
                required=" ".join(r["requirements"]),
                retained=" ".join(sorted(set(r["kept"]) & set(r["requirements"]))),
                next_trace=" ".join(r["next"]),
            )
        )
        prior = (prior | lost) - set(r["kept"])
save("multi-turn", turns)
