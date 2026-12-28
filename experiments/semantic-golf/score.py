"""Score exact dependent/head byte spans on a narrow UD projection."""

import sys, subprocess, json
from pathlib import Path
from statistics import mean


def ud(path):
    for sent in path.read_text().split("\n\n"):
        words = [x.split("\t") for x in sent.splitlines() if x.split("\t")[0].isdigit()]
        if not any(w[1].isdecimal() for w in words):
            continue
        buf = bytearray()
        spans = {}
        for w in words:
            a = len(buf)
            buf.extend(w[1].encode())
            spans[w[0]] = (a, len(buf))
            if "SpaceAfter=No" not in w[9]:
                buf.extend(b" ")
        gold = {
            ("quantity", *spans[w[0]], *spans[w[6]])
            for w in words
            if w[1].isdecimal() and w[7].split(":")[0] == "nummod" and w[6] in spans
        }
        yield buf.decode().rstrip(), gold


def infer(stage, texts):
    data = "\n".join(texts) + "\n"
    output = subprocess.check_output(
        (
            stage
            if isinstance(stage, tuple)
            else ["target/release/semantic-golf", str(stage)]
        ),
        input=data,
        text=True,
    )
    rows = output.splitlines()
    assert len(rows) == len(texts)
    for s, row in zip(texts, rows):
        edges = set()
        for item in row.split():
            k, *args = item.split(",")
            a, b, c, d = map(int, args)
            for i, j in [(a, b), (c, d)]:
                assert 0 <= i < j <= len(s.encode())
                s.encode()[i:j].decode()
            if k != "number":
                edges.add((k, a, b, c, d))
        yield edges


def ratio(a, b):
    return round(100 * a / b, 3) if b else None


def metrics(t, p, g):
    return [t, p, g, ratio(t, p), ratio(t, g), ratio(2 * t, p + g)]


def score(rows, stage, projection):
    t = p = g = covered = nt = np = ng = exact = 0
    for (_, gold), found in zip(rows, infer(stage, [s for s, _ in rows])):
        if projection:
            found = {e for e in found if e[0] == "quantity"}
        covered += bool(found)
        exact += found == gold
        t += len(found & gold)
        p += len(found)
        g += len(gold)

        def nodes(edges):
            return {span for _, a, b, c, d in edges for span in ((a, b), (c, d))}

        left, right = nodes(found), nodes(gold)
        nt += len(left & right)
        np += len(left)
        ng += len(right)
    return metrics(t, p, g) + [len(rows), covered, exact] + metrics(nt, np, ng)


def suite(data, stages, projection):
    results = {}
    for stage in stages:
        table = {lang: score(rows, stage, projection) for lang, rows in data.items()}
        sums = list(
            map(
                sum,
                zip(
                    *[
                        [r[i] for i in (0, 1, 2, 6, 7, 8, 9, 10, 11)]
                        for r in table.values()
                    ]
                ),
            )
        )
        total = metrics(*sums[:3]) + sums[3:6] + metrics(*sums[6:])
        macro = round(mean(r[5] or 0 for r in table.values()), 3)
        print(stage, total, macro, file=sys.stderr)
        results["external" if isinstance(stage, tuple) else stage] = dict(
            total=total, macroF1=macro, byLanguage=table
        )
    return results


if __name__ == "__main__":
    split = sys.argv[1]
    data = {
        p.name: list(ud(p))
        for p in sorted(Path("target", split).iterdir())
        if len(p.name) == 2
    }
    assert len(data) == (14 if split == "dev" else 17)
    print(
        json.dumps(
            suite(
                data,
                (
                    [tuple(sys.argv[2:])]
                    if len(sys.argv) > 2
                    else (range(17) if split == "dev" else [1, 14, 15, 16])
                ),
                True,
            ),
            indent=1,
        )
    )
