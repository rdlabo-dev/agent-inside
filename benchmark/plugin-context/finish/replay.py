"""Compare three completion paths with local packages and a scripted provider."""

import argparse
import csv
import json
import os
import shutil
import subprocess
import tempfile
from pathlib import Path

here = Path(__file__).resolve().parent


def check(root, arm):
    sdk = root / arm
    app = root / "apps" / arm
    py = sdk / ".venv/bin/python"
    env = dict(os.environ, PYTHONDONTWRITEBYTECODE="1", PYTHONPATH=f"{app}{os.pathsep}{root / 'mypy'}")
    env.pop("NODE_PATH", None)
    with tempfile.TemporaryDirectory(dir=app, prefix="finish-app-") as t:
        local = Path(t)
        for name in ("examples.json", "rules.ts", "rules.py", "packing.ts", "packing.py"):
            shutil.copyfile(here.parent / "packing" / name, local / name)
        for name in ["check.mjs", "check.py", *(["answer.ts", "answer.py"] if arm != "main" else [])]:
            shutil.copyfile(here / name, local / name)

        def run(*cmd):
            return subprocess.check_output(cmd, cwd=local, env=env, text=True, timeout=100)

        if arm != "main":
            run(
                sdk / "node_modules/.bin/tsc",
                "--target",
                "es2023",
                "--module",
                "NodeNext",
                "--noEmit",
                "--strict",
                "--noUncheckedIndexedAccess",
                "--allowImportingTsExtensions",
                "answer.ts",
                "rules.ts",
            )
            run(py, "-B", "-m", "mypy", "--cache-dir", local / "types", "--strict", "answer.py", "rules.py")
        ts = json.loads(run("node", "check.mjs", arm))
        python = json.loads(run(py, "-B", "check.py", arm))
        assert len(ts) == (17 if arm == "main" else 26)
        assert ts == python
        for lang, observed in (("ts", ts), ("py", python)):
            for r in observed:
                yield dict(arm=arm, sdk=lang, **r)


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--root", type=Path, required=True)
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--arms", nargs="+", choices=["main", "a", "b", "c", "d"], default=["main"])
    args = ap.parse_args()
    if not __debug__ or args.out.exists():
        ap.error("Use Python without -O and a new destination CSV.")
    records = [row for arm in args.arms for row in check(args.root.resolve(), arm)]
    peers = {}
    for r in records:
        key = r["route"], r["condition"], r["id"]
        values = {k: v for k, v in r.items() if k not in ("arm", "sdk")}
        assert peers.setdefault(key, values) == values, (r, peers[key])
    with args.out.open("x", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=list(records[0]), lineterminator="\n")
        writer.writeheader()
        writer.writerows(records)
    print(len(records), "observations;", len(peers), "route/case pairs. Matched between languages and available SDKs.")
