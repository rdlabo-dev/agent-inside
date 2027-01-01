"""Exercise the user's plugin as an external consumer. No model credentials required."""

import argparse
import csv
import json
import os
import shutil
import subprocess
import tempfile
from collections import Counter
from pathlib import Path

folder = Path(__file__).resolve().parent
arms = ("main", "a", "b", "c", "d")


def run(argv, dest, env):
    p = subprocess.run(argv, cwd=dest, env=env, text=True, capture_output=True, timeout=110)
    if p.returncode:
        print(p.stdout[-1300:], p.stderr[-2400:])
        p.check_returncode()
    return p.stdout


def measurements(base, arm):
    host = base / arm
    consumer = base / "apps" / arm
    py = host / ".venv/bin/python"
    env = dict(os.environ, PYTHONPATH=f"{consumer}{os.pathsep}{base / 'mypy'}", PYTHONDONTWRITEBYTECODE="1")
    env.pop("NODE_PATH", None)
    with tempfile.TemporaryDirectory(dir=consumer, prefix="pack-study-") as scratch:
        dest = Path(scratch)
        for src in folder.iterdir():
            if src.suffix in (".py", ".ts", ".mjs", ".json") and src.name != "replay.py":
                shutil.copyfile(src, dest / src.name)
        run(
            [
                host / "node_modules/.bin/tsc",
                "--target",
                "es2023",
                "--module",
                "NodeNext",
                "--noEmit",
                "--strict",
                "--noUncheckedIndexedAccess",
                "--allowImportingTsExtensions",
                "packing.ts",
                "purpose.ts",
                "shop.ts",
                "rules.ts",
            ],
            dest,
            env,
        )
        run(
            [
                py,
                "-B",
                "-m",
                "mypy",
                "--cache-dir",
                str(dest / "types"),
                "--strict",
                "packing.py",
                "purpose.py",
                "rules.py",
                "shop.py",
            ],
            dest,
            env,
        )
        for phase, flags in (("initial", []), ("language", ["--local"]), ("purpose", ["--purpose"])):
            for lang, cmd in (("ts", ["node", "verify.mjs"]), ("py", [py, "-B", "verify.py"])):
                result = json.loads(run([*cmd, *flags], dest, env))
                assert result["direct"] == result["mcp"] == {"bottles": 25, "confirmed": True}
                assert result["revoked"] == {"initial": 5, "language": 4, "purpose": 6}[phase]
                assert len(result["output"]) == {"initial": 220, "language": 124, "purpose": 96}[phase]
                for r in result["output"]:
                    assert r["tools"] == r["stored"] and r["calls"] == 2
                    note = r.pop("note")
                    yield dict(
                        arm=arm,
                        sdk=lang,
                        phase=phase,
                        **r,
                        index=note["index"] if note else "",
                        text=note["text"] if note else "",
                    )


def save(file, rows):
    with file.open("x", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=list(rows[0]), lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)


def record(data, out):
    rows = sorted(
        data, key=lambda r: tuple(str(r[k]) for k in ("arm", "sdk", "phase", "strategy", "run", "method", "id"))
    )
    seen, compare, counts = set(), {}, {}
    for r in rows:
        unique = tuple(r[k] for k in ("arm", "sdk", "phase", "strategy", "run", "method", "id"))
        assert unique not in seen
        seen.add(unique)
        signal = tuple(r[k] for k in ("text", "index", "outcome", "tools", "calls", "stored"))
        assert compare.setdefault(unique[2:], signal) == signal, (unique, compare[unique[2:]], signal)
        group = "concurrent" if r["run"] != "serial" else "lexicon" if r["id"].startswith("case-") else "original"
        if r["phase"] == "purpose":
            group = "purpose"
        key = (*unique[:4], group)
        c = counts.setdefault(key, Counter())
        c[r["outcome"]] += 1
        c["total"] += 1
        for field in ("calls", "tools", "bytes"):
            c[field] += int(r[field])
    summary = []
    for (arm, sdk, phase, strategy, group), c in counts.items():
        summary.append(
            dict(
                arm=arm,
                sdk=sdk,
                phase=phase,
                strategy=strategy,
                group=group,
                **{
                    k: c[k]
                    for k in ("total", "correct", "wrong", "unwanted", "missed", "quiet", "calls", "tools", "bytes")
                },
            )
        )
    out.mkdir(parents=True, exist_ok=False)
    save(out / "receipts.csv", rows)
    save(out / "scores.csv", summary)
    print("Saved", len(rows), "measurements, exactly", len(compare), "distinct test settings per package/language.")
    print(
        "Same observed field, value, disposition, tool, storage and generation counts. Compare byte counts separately."
    )


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--root", type=Path, required=True)
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--arms", nargs="+", choices=arms, default=["main"])
    a = ap.parse_args()
    if not __debug__ or a.out.exists():
        ap.error("Choose a new output directory, and run without -O.")
    record((r for arm in a.arms for r in measurements(a.root.resolve(), arm)), a.out)
