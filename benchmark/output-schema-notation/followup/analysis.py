import gzip
import itertools
import json
import math
import re
from statistics import NormalDist

import numpy as np
import tiktoken
from stats import archive, avg, check_ids, group, interval, out, relaxed, write

tasks = {r["key"]: r for r in json.load(gzip.open("../results/tasks.json.gz"))}
enc = tiktoken.get_encoding("o200k_base")


def same_type(a, b):
    numbers = (int, float)
    return type(a) is type(b) or (type(a) in numbers and type(b) in numbers)


def plain_log(path):
    with path.open(encoding="utf-8") as f:
        return [json.loads(line) for line in f if line.strip()]


def load(stage):
    plan = json.loads((out / (stage + ".json")).read_text())
    p = out / (stage + ".jsonl")
    rows = plain_log(p) if p.exists() else archive(str(p) + ".gz")
    check_ids(rows, plan["queue"])
    trials = {r["id"]: r for r in rows}
    for j in plan["jobs"]:
        r = trials[j["id"]]
        steps = r["steps"]
        assert all(s["model"] == j["model"] for s in steps)
        fixed = j["fixed"]
        t = tasks.get(j["key"])
        needs = t["needs"][int(fixed) :] if t else []
        if not t:
            i = int(j["key"].split("-")[1])
            names = steps[0]["body"]["tools"]
            needs = [names[int(i % 4 in (1, 2))]["name"]]
        calls = r["calls"][int(fixed) :]
        proposals = [(name, arg) for s in steps for name, arg in s["proposals"]]
        names = [n for n, _ in proposals]
        first = names[0] in needs if names else not needs
        out_text = (r.get("answer") or "").strip()
        ambiguous = j.get("level") == 5
        eligible = not ambiguous
        abstain = not names and bool(re.search("教えて|確認|指定|不明|わかりません|どちら|選べません|[?？]", out_text))
        ok = r["success"] if eligible else (abstain or (r["exact"] and calls and all(c["valid"] for c in calls)))
        structure = False
        typed = False
        proof = []
        for name, arg in proposals:
            try:
                val = json.loads(arg).get("id")
            except (ValueError, AttributeError):
                continue
            if isinstance(val, (dict, list)):
                structure = True
                proof.append(["shape", name, arg])
            d = next((x for x in t["defs"] if x["name"] == name), None) if t else None
            expected = d.get("input", t["id"]) if d else ""
            if val is not None and (
                not same_type(val, expected) or (str(expected).startswith("00") and str(val) == str(int(expected)))
            ):
                typed = True
                proof.append(["type/id", name, arg, expected])
        if t and t.get("group") in [6, 7, 12] and not r["exact"] and r["evidence"]:
            states = {6: ["なし", "未取得"], 7: ["未確定", "未取得", "0", "空"], 12: ["未確定", "0"]}[t["group"]]
            if out_text in states and t["expected"] in states:
                structure = True
                proof.append(["state", out_text, t["expected"]])

        def usage(k):
            return sum(s[k] for s in steps) if all(s[k] is not None for s in steps) else None

        def cost(s):
            return len(
                enc.encode_ordinary(json.dumps(s["body"].get("tools", []), ensure_ascii=False, separators=(",", ":")))
            )

        yield dict(
            stage=stage,
            id=j["id"],
            phase=str(j["phase"]),
            model=j["model"],
            key=j["key"],
            cluster=j["cluster"],
            kind=j["kind"],
            rep=j["rep"],
            arm=j["a"],
            desc=j["desc"],
            level=j.get("level"),
            natural=j.get("natural"),
            exp=j.get("exp"),
            success=int(bool(ok)),
            strict=int(r["success"]),
            choice=int(first) if eligible else None,
            ready_choice=int(first and not (not fixed and names and names[0] == "resolve")) if eligible else None,
            premature=int(bool(not fixed and names and names[0] == "resolve")),
            first_execution=int(bool(calls and calls[0]["valid"] and calls[0]["name"] in needs))
            if needs and eligible
            else None,
            wrong=int(bool(names) and not first) if eligible else None,
            abstain=int(abstain),
            extra=r["extra"],
            retry=len(names) - len(set(names)),
            structure=int(structure),
            typed=int(typed),
            proof=json.dumps(proof, ensure_ascii=False),
            calls=len(calls),
            llm=len(steps),
            initial=steps[0]["input"],
            definition=cost(steps[0]),
            all_definitions=sum(map(cost, steps)),
            input=usage("input"),
            output=usage("output"),
            cached=usage("cached"),
            reasoning=usage("reasoning"),
            total=usage("input") + usage("output"),
            ms=r["ms"],
            soft=int(relaxed(t, out_text) and r["evidence"] and not r["forbidden"]) if t else None,
        )


def sets(rows):
    for phase, g in group(rows, lambda r: r["phase"]).items():
        if phase == "3":
            for d, v in group(g, lambda r: r["desc"]).items():
                yield "desc_" + str(d), v
        elif phase == "4":
            for level, v in group(g, lambda r: r["level"]).items():
                yield "L" + str(level), v
                for tag, u in group(v, lambda r: (r["kind"], r["natural"])).items():
                    yield f"L{level}-{tag[0]}-{tag[1]}", u
        elif phase == "7":
            for model, v in group(g, lambda r: r["model"]).items():
                yield model, [r for r in v if r["rep"] == 1]
                if model == "gpt-6-luna":
                    yield "repeat-luna", v
        else:
            yield phase, g
            if phase == "1":
                for exp, v in group(g, lambda r: r["exp"]).items():
                    yield "original-" + str(exp), v
            if phase == "5":
                yield "handoff", [r for r in g if "resolve" in tasks[r["key"]]["needs"]]


def summaries(rows):
    for tag, g in sets(rows):
        for a, v in group(g, lambda r: r["arm"]).items():
            sums = sum(x["success"] for x in v)
            jitter = [
                i["success"] != j["success"]
                for b in group(v, lambda r: r["key"]).values()
                for i, j in itertools.combinations(b, 2)
            ]
            yield dict(
                group=tag,
                arm=a,
                n=len(v),
                wins=sums,
                per_success=sum(r["total"] for r in v) / sums if sums else None,
                jitter=np.mean(jitter) if jitter else None,
                **{
                    k: avg([r for r in v if r[k] is not None], k)
                    for k in list(v[0])[list(v[0]).index("success") :]
                    if k != "proof"
                },
            )


def inference(tag, label, blocks, weights, m):
    k0 = next(iter(weights))
    res = dict(group=tag, comparison=label, n=len(blocks), multiplicity=m)
    for metric in ["success", "ready_choice", "choice", "total", "extra", "retry", "initial", "definition"]:
        if any(b[k0][metric] is None for b in blocks):
            continue
        diff = [
            sum(w * b[k][metric] for k, w in weights.items())
            * (100 if metric in ("success", "choice", "ready_choice") else 1)
            for b in blocks
        ]
        res[metric] = round(np.mean(diff), 6)
        for col in ("cluster", "kind"):
            keys = [b[k0][col] for b in blocks]
            if metric == "success":
                res[col + "s"] = len(set(keys))
            limits = interval(diff, keys, m)
            for key, val in zip(["lo", "hi", "adj_lo", "adj_hi"], limits):
                res[f"{metric}_{col}_{key}"] = val
        if metric == "success":
            disc = np.mean(np.array(diff) != 0)
            res["discordance"] = disc
            res["gain"] = sum(x > 0 for x in diff)
            res["loss"] = sum(x < 0 for x in diff)
            for margin in (2, 5):
                lows = [res.get("success_" + x + "_adj_lo") for x in ("cluster", "kind")]
                res["ni_" + str(margin)] = (
                    all(x is not None and x > -margin for x in lows) and len(set(diff)) > 1 and len(weights) == 2
                )
                if len(weights) == 2 and disc:
                    res["pairs_" + str(margin)] = math.ceil(
                        disc * ((NormalDist().inv_cdf(1 - 0.025 / m) + 0.842) * 100 / margin) ** 2
                    )
    return res


factor = dict(zip("ABHCIJKE", [(i & 1, (i >> 1) & 1, (i >> 2) & 1) for i in range(8)]))


def factorial():
    for n in (1, 2, 3):
        for indices in itertools.combinations(range(3), n):
            yield (
                "*".join("AOT"[i] for i in indices),
                {a: math.prod(2 * bits[i] - 1 for i in indices) / 2 ** (3 - n) for a, bits in factor.items()},
            )


def tests(rows):
    for tag, g in sets(rows):
        if tag.startswith("L") and "-" in tag:
            continue
        blocks = [{x["arm"]: x for x in b} for b in group(g, lambda x: (x["key"], x["rep"])).values()]
        arms = list(blocks[0])
        if tag == "2":
            for label, weights in factorial():
                yield inference(tag, label, blocks, weights, 13)
            pairs = [tuple(p) for p in ("AI", "IJ", "IK", "JE", "IE", "ID")]
            m = 13
        elif tag.startswith("desc") or tag.startswith("L"):
            pairs = [("A", "I")]
            m = 4 if tag.startswith("desc") else 6
        elif tag in ("5", "handoff"):
            pairs = [("P0", "P1"), ("P0", "P2"), ("P0", "P3"), ("P3", "P1")]
            m = 4
        elif tag.startswith("gpt") or tag == "repeat-luna":
            pairs = [("A", "I"), ("Current", "E"), ("Current", "I")]
            m = 3
        else:
            pairs = [(arms[0], a) for a in arms[1:] if a != "F"]
            m = len(pairs)
        for a, b in pairs:
            yield inference(tag, a + "->" + b, blocks, {a: -1, b: 1}, m)


def main():
    rows = list(load("main")) + list(load("repeat"))
    write("trials", rows)
    write("summary", summaries(rows))
    write("contrasts", tests(rows))
    leave = []
    for tag, g in sets(rows):
        for name in sorted({x["kind"] for x in g}):
            for a, v in group([r for r in g if r["kind"] != name], lambda r: r["arm"]).items():
                leave.append(
                    dict(group=tag, excluded=name, arm=a, n=len(v), success=avg(v, "success"), total=avg(v, "total"))
                )
    write("leave-one-out", leave)


if __name__ == "__main__":
    main()
