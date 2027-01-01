"""Replay recorded cases without modifying the checkout, importing SDK internals, or using a network."""

import argparse
import csv
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
ARMS = ("main", "a", "b", "c", "d")


def load_csv(p):
    with p.open(newline="") as f:
        return list(csv.DictReader(f))


def compare(reference, actual, arms):
    old = [r for r in load_csv(HERE / reference) if r["arm"] in arms]
    new = load_csv(actual)

    # Record order has no meaning for concurrent completions. Preserve all values and multiplicity.
    def values(items):
        return sorted(tuple(sorted(r.items())) for r in items)

    assert old and values(old) == values(new), f"Measured values changed: {reference}"
    print(reference, len(new), "rows matched", flush=True)


def run(*args, env=None, capture=False):
    return subprocess.run(
        args, cwd=HERE, check=True, text=True, env=env, stdout=subprocess.PIPE if capture else None
    ).stdout


def built_repo(host, work, mypy):
    """Use npm workspaces and the locally built wheel. The study also tests packaged tarballs."""
    py = host / ".venv/bin/python"
    assert py.is_file() and (host / "node_modules/.bin/tsc").exists(), "First run npm run setup at the repository root"
    app = work / "apps/main"
    app.mkdir(parents=True)
    (app / "package.json").write_text('{"private":true,"type":"module"}')
    (work / "main").symlink_to(host, target_is_directory=True)
    (app / "node_modules").symlink_to(host / "node_modules", target_is_directory=True)
    module = run(py, "-B", "-I", "-c", "import agent_inside; print(agent_inside.__file__)", capture=True)
    (app / "agent_inside").symlink_to(Path(module.strip()).parent, target_is_directory=True)
    if mypy:
        (work / "mypy").symlink_to(mypy.resolve(strict=True), target_is_directory=True)
    else:
        run(py, "-B", "-I", "-m", "mypy", "--version")


def check(work, temp, arms):
    py = work / "main/.venv/bin/python"
    run(py, "-B", "packing/replay.py", "--root", work, "--arms", *arms, "--out", temp / "packing")
    for name in ["scores.csv", "receipts.csv"]:
        compare("packing/results/" + name, temp / "packing" / name, arms)
    run(py, "-B", "finish/replay.py", "--root", work, "--arms", *arms, "--out", temp / "finish.csv")
    compare("finish/results.csv", temp / "finish.csv", arms)
    run(py, "-B", "inputs/verify.py", work)
    data = json.loads(run(py, "-B", "preferences/reproduce.py", work, capture=True))
    assert data == json.loads((HERE / "preferences/results.json").read_text())["summary"]
    print("Order screen, 13 cases × 4 configurations × 2 SDKs matched.")
    print("Checked local calls and saved records. No live model was used.")


def demo():
    expected = ["売場 6本入りで4箱、端数1本", "配送 12本入りで2箱、端数1本", "未選択 補足なし"]
    for question, rows in [
        ([], expected),
        (["Aを5本ずつ詰めると何箱？"], [s.split()[0] + " 5本入りで5箱、端数0本" for s in expected]),
        (["Bは何箱になる？"], [s.split()[0] + " 補足なし" for s in expected]),
    ]:
        for cmd in (["node", "packing/try.ts"], [sys.executable, "-B", "packing/try.py"]):
            assert run(*cmd, *question, capture=True).splitlines() == rows
    print("Two local exercises matched for three screens and three questions.", flush=True)
    recorded = (HERE / "packing/results/by-question.csv").read_text()
    assert run(sys.executable, "-B", "packing/by_question.py", capture=True) == recorded
    print("All 16 purpose cases matched the recorded labels and cross-package observations.", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--sdk", type=Path, help="Checkout of the #624 SDK after npm run setup")
    mode.add_argument("--root", type=Path, help="Installed experiment consumers in apps/<arm>")
    parser.add_argument("--mypy", type=Path, help="Location of mypy 1.18.2 if separate from the SDK venv")
    parser.add_argument("--all", action="store_true", help="Also replay the four prototype packages (requires --root)")
    args = parser.parse_args()
    if not __debug__ or (args.all and not args.root):
        parser.error("Do not use Python -O. --all requires --root.")
    os.environ["PYTHONDONTWRITEBYTECODE"] = "1"
    for name in ("NODE_PATH", "PYTHONPATH"):
        os.environ.pop(name, None)
    demo()
    if args.sdk or args.root:
        with tempfile.TemporaryDirectory(prefix="app-context-") as scratch:
            t = Path(scratch)
            if args.sdk:
                built_repo(args.sdk.resolve(strict=True), t, args.mypy)
            check(args.root.resolve(strict=True) if args.root else t, t, ARMS if args.all else ["main"])
