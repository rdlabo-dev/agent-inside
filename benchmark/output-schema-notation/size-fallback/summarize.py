import csv
import gzip
import json
from pathlib import Path

import tiktoken

enc = tiktoken.get_encoding("o200k_base")
out = Path("results")


def write(name, rows):
    with (out / (name + ".csv")).open("w") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0]), lineterminator="\n")
        w.writeheader()
        w.writerows(rows)


def read(name):
    return list(csv.DictReader((out / (name + ".csv")).open()))


def size(s):
    return len(json.dumps(s, ensure_ascii=False).encode())


def fields(s):
    if "properties" in s:
        return len(s["properties"]) + sum(fields(x) for x in s["properties"].values())
    return sum(fields(v) for v in s.values() if isinstance(v, dict)) + sum(fields(x) for x in s.get("anyOf", []))


def closures(h):
    return h.count('"additionalProperties":false')


def unsupported(h):
    return any('"' + k + '":' in h for k in ["oneOf", "enum", "pattern"])


def summarize():
    data = json.load(gzip.open(out / "raw/offline.json.gz"))
    for r in json.load(gzip.open(out / "raw/catalog.json.gz")):
        data.append(dict(r, name="catalog" + str(r["group"]) + "-" + str(r["i"]), sends=[r["log"][-1]["bytes"]]))
    rows = []
    oracle = []
    for r in data:
        name, arm, log = r["name"], r["arm"], r["log"]
        if not log:
            continue
        t = log[0]
        end = log[-1]
        sent = bool(r["sends"])
        hints = end["hints"] if sent else []
        attempt = [x for x in log if x["kind"] == "E"]
        rows.append(
            dict(
                case=name,
                arm=arm,
                initial=t["bytes"],
                final=end["bytes"] if sent else 0,
                mode=end["kind"] if sent else "stop",
                checks=len(log),
                before=sum(map(bool, t["hints"])),
                kept=sum(map(bool, hints)),
                prior=t["reads"],
                reads=end["reads"] if sent else 0,
                attempts=len(attempt),
                conversions=sum(len(x["hints"]) for x in attempt),
                unchanged=sum(a == b for x in attempt for a, b in zip(t["hints"], x["hints"])),
                typed=sum(bool(h and h != a) for a, h in zip(t["hints"], hints)),
                unsupported=sum(unsupported(h) for x in attempt for h in t["hints"]),
                no_saving=sum(a == b and not unsupported(a) for x in attempt for a, b in zip(t["hints"], x["hints"])),
                lost_closures=sum(closures(a) for a, b in zip(t["hints"], hints) if b and b != a),
                omitted=len(t["hints"]) - sum(map(bool, hints)) if sent else "",
                original_hint_bytes=sum(len(h.encode()) for h in t["hints"]),
                hint_bytes=sum(len(h.encode()) for h in hints),
                hint_tokens=len(enc.encode("\n".join(hints))),
                stop=r.get("error", ""),
                sends=len(r["sends"]),
            )
        )
        if arm == "C" and attempt:
            x = attempt[0]
            savings = sorted([size(a) - size(b) for a, b in zip(t["hints"], x["hints"]) if a != b], reverse=True)
            assert sum(savings) == t["bytes"] - x["bytes"]
            if x["bytes"] > 65536:
                continue
            left = t["bytes"]
            k = 0
            while left > 65536:
                left -= savings[k]
                k += 1
            items = [(size(a) - size(b), closures(a)) for a, b in zip(t["hints"], x["hints"]) if a != b]

            def choose(order):
                remain = t["bytes"]
                loss = 0
                for index, (saving, cost) in enumerate(order, 1):
                    remain -= saving
                    loss += cost
                    if remain <= 65536:
                        return index, loss, remain

            _, greedy_loss, _ = choose(sorted(items, key=lambda x: -x[0]))
            safe_count, safe_loss, safe_size = choose(sorted(items, key=lambda x: (x[1], -x[0])))
            oracle.append(
                dict(
                    case=name,
                    tools=len(t["hints"]),
                    fields=sum(fields(json.loads(h)) for h in t["hints"]),
                    all_count=len(savings),
                    all_size=x["bytes"],
                    minimum_count=k,
                    minimum_size=left,
                    full_left=len(t["hints"]) - k,
                    all_lost_closures=sum(cost for _, cost in items),
                    minimum_lost_closures=greedy_loss,
                    safe_count=safe_count,
                    safe_lost_closures=safe_loss,
                    safe_size=safe_size,
                )
            )
    write("boundary-tests", rows)
    write("compression", oracle)
    rates = []
    for p in ["grid", "pad", "catalog", "question", "plugin", "hidden"]:
        for arm in "ABC":
            pairs = [(x, y) for x, y in zip(rows[::3], rows["ABC".index(arm) :: 3]) if x["case"].startswith(p)]

            def count(f):
                return sum(bool(f(a, b)) for a, b in pairs)

            rates.append(
                dict(
                    panel=p,
                    arm=arm,
                    n=len(pairs),
                    admitted=count(lambda a, b: b["sends"]),
                    stops=count(lambda a, b: b["stop"] == "request_size"),
                    kept=count(lambda a, b: b["kept"]),
                    lost_A=count(lambda a, b: a["sends"] and a["before"] > a["kept"]),
                    rescued=count(lambda a, b: a["sends"] and a["before"] > a["kept"] and b["kept"]),
                    prior=count(lambda a, b: a["prior"]),
                    read_kept=count(lambda a, b: b["reads"]),
                    reads_rescued=count(lambda a, b: a["sends"] and a["prior"] > a["reads"] and b["reads"]),
                    admission_rescued=count(lambda a, b: not a["sends"] and b["sends"]),
                    regressed=count(lambda a, b: a["sends"] and not b["sends"]),
                    unnecessary=count(lambda a, b: a["initial"] <= 65536 and b["typed"]),
                )
            )
    write("rescue-rates", rates)
    py = sum([read("python-" + a) for a in "ABC"], [])
    write(
        "sdk-parity",
        [
            dict(
                arm=a,
                stream=s,
                n=len(g),
                same=sum(x["same_hints"] == "1" for x in g),
                semantic=sum(x["semantic"] == "1" for x in g),
                stops=sum(bool(x["stop"]) for x in g),
            )
            for a in "ABC"
            for s in "01"
            if (g := [x for x in py if x["arm"] == a and x["stream"] == s and x["semantic"] != "NA"])
        ],
    )


if __name__ == "__main__":
    summarize()
