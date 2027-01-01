"""Build a standalone HTML document. Bundle the exact TypeScript plugin and use recorded observations."""

import argparse
import csv
import json
import subprocess
from pathlib import Path

here = Path(__file__).resolve().parent
root = here.parent
parser = argparse.ArgumentParser()
parser.add_argument("--sdk", type=Path, default=root.parents[1], help="Prepared SDK source checkout")
parser.add_argument("--out", type=Path, default=root / "index.html")
args = parser.parse_args()
files = [
    "packing/packing",
    "packing/shop",
    "packing/purpose",
    "packing/rules",
    "packing/try",
    "preferences/labels",
    "preferences/app",
    "inputs/apps",
    "finish/answer",
]
code = {k: {lang: (root / f"{k}.{lang}").read_text() for lang in ["ts", "py"]} for k in files}


def rows(path):
    with (root / path).open(newline="") as f:
        return list(csv.DictReader(f))


def load(path):
    return json.loads((root / path).read_text())


data = dict(
    code=code,
    decisions=rows("ownership/matrix.csv"),
    byQuestion=rows("packing/results/by-question.csv"),
    results=[r for r in rows("packing/results/scores.csv") if r["arm"] == "main" and r["sdk"] == "ts"],
    finishes=[
        r
        for r in rows("finish/results.csv")
        if r["arm"] == ("a" if r["route"] == "answer" else "main") and r["sdk"] == "ts" and r["condition"] == "ordinary"
    ],
    labels=load("preferences/results.json")["summary"],
    choices={
        r["id"]: r
        for r in load("inputs/results.json")["observations"]
        if r["id"]
        in {"shop", "counter", "original-ignored-hint", "shop-false-answer", "original-once", "original-once-integer"}
    },
)
bundle = subprocess.check_output(
    [
        str((args.sdk / "node_modules/.bin/esbuild").resolve()),
        "lesson.ts",
        "--bundle",
        "--platform=browser",
        "--format=iife",
        "--global-name=Workshop",
        "--target=es2020",
        f"--tsconfig={(args.sdk / 'tsconfig.json').resolve()}",
        "--charset=utf8",
        "--minify",
    ],
    cwd=here,
    text=True,
)
assert len(data["finishes"]) == 18
assert len(data["decisions"]) == 12 and len(data["choices"]) == 6
source = (here / "index.in.html").read_text()
assert source.count("__ROWS__") == source.count("__HOOK__") == 1
source = source.replace("__CSS__", (here / "style.css").read_text()).replace("__PAGE__", (here / "page.js").read_text())
source = source.replace("__HOOK__", bundle).replace(
    "__ROWS__", json.dumps(data, ensure_ascii=False, separators=(",", ":")).replace("<", r"\u003c")
)
args.out.write_text(source)
print("Standalone HTML", args.out.stat().st_size, "B")
