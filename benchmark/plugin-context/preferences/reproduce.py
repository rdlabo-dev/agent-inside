"""Re-run the fixed rows against an already built, offline pair of public packages."""

import argparse
import json
import os
import shutil
import subprocess
from collections import Counter
from copy import deepcopy
from pathlib import Path
from tempfile import TemporaryDirectory

HERE = Path(__file__).resolve().parent
MODES = ("control", "fixed", "plugin", "ephemeral")
INPUTS = ("app.ts", "app.py", "labels.ts", "labels.py", "screen.json", "cases.json", "test.mjs", "test.py")
CASES = json.loads((HERE / "cases.json").read_text())["cases"]
CATALOGS = json.loads((HERE / "screen.json").read_text())["labels"]
LABELS = [label for language in CATALOGS.values() for label in language.values()]


def run(work):
    app = work / "apps/main"
    python = work / "main/.venv/bin/python"
    tsc = work / "main/node_modules/.bin/tsc"
    assert (app / "node_modules/@agent-inside/core/package.json").is_file()
    assert (app / "agent_inside/__init__.py").is_file()
    with TemporaryDirectory(dir=app, prefix="order-labels-") as folder:
        here = Path(folder)
        for source in INPUTS:
            shutil.copyfile(HERE / source, here / source)
        (here / "package.json").write_text('{"private":true,"type":"module"}')
        env = dict(
            os.environ,
            NODE_DISABLE_COMPILE_CACHE="1",
            PYTHONDONTWRITEBYTECODE="1",
            PYTHONPATH=os.pathsep.join([str(app), str(work / "mypy")]),
            MYPY_CACHE_DIR=str(here / ".mypy_cache"),
            TMPDIR=folder,
        )
        env.pop("NODE_PATH", None)

        def command(*args):
            process = subprocess.run(args, cwd=here, env=env, stdout=subprocess.PIPE, text=True, timeout=120)
            if process.returncode:
                raise RuntimeError(f"{args[0]} failed\n{process.stdout[-2000:]}")
            return process.stdout

        command(
            tsc,
            "--strict",
            "--target",
            "ES2023",
            "--module",
            "NodeNext",
            "--resolveJsonModule",
            "--allowImportingTsExtensions",
            "--skipLibCheck",
            "--types",
            "node",
            "--noEmit",
            "app.ts",
            "labels.ts",
        )
        command(python, "-B", "-m", "mypy", "--strict", "--no-incremental", "app.py", "labels.py")
        return {
            "ts": [json.loads(line) for line in command("node", "test.mjs").splitlines()],
            "py": [json.loads(line) for line in command(python, "-B", "test.py").splitlines()],
        }


def compact(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"))


def model_fields(request, sdk):
    if sdk == "ts":
        user = next(message["content"][0]["text"] for message in request["prompt"] if message["role"] == "user")
        outputs = [
            message["content"][0]["output"]["value"] for message in request["prompt"] if message["role"] == "tool"
        ]
    else:
        user = request["question"]
        outputs = [entry["result"] for entry in request["history"] if "call" in entry]
    return {"user": user, "evidence": outputs}


def classify(actual, expected):
    if expected is None:
        return "unnecessary" if actual else "declined"
    if not actual:
        return "missed"
    return "correct" if actual == expected else "wrong"


def inspect(row, mode, data, baseline, sdk):
    assert data["id"] == row["id"] and data["mode"] == mode
    assert data["reads"] == row["reads"] and data["stored"] == (not row.get("revoked"))
    frames = data["requests"]
    assert len(frames) == len(baseline) == (2 if row["reads"] and not row.get("revoked") else 1)
    shown = mode == "ephemeral" and row["ephemeral"]
    assert data["storedReads"] == (0 if shown or not data["stored"] else len(row["reads"]))
    views = [model_fields(request, sdk) for request in frames]
    assert not views[0]["evidence"]
    observed = None
    for i, (request, view) in enumerate(zip(frames, views, strict=True)):
        additions = sum(compact(request).count(label) for label in LABELS)
        if shown:
            header, question = view["user"].split("\nUser request: ")
            assert question == row["question"]
            assert json.loads(header[header.index("{") :]) == {"orderStatusLabels": CATALOGS[row["locale"]]}
        else:
            assert view["user"] == row["question"]
        evidence = view["evidence"]
        if i:
            if len(evidence) == 1 and isinstance(evidence[0], str):
                raw, note = evidence[0].split("\n")
                assert raw == compact({"status": row["status"]})
                assert note.startswith("画面の表示名「") and note.endswith("」")
                observed = note.removeprefix("画面の表示名「")[:-1]
                assert observed in LABELS
            else:
                assert evidence == [{"status": row["status"]} for _ in row["reads"]]
        assert additions == (len(CATALOGS[row["locale"]]) if shown else int(observed is not None))
        # An intervention may change only the authorized result in this request.
        if not shown:
            expected = deepcopy(baseline[i])
            if observed:
                if sdk == "ts":
                    expected["prompt"][-1]["content"][0]["output"] = {"type": "text", "value": evidence[0]}
                else:
                    expected["history"][-1]["result"] = evidence[0]
            assert request == expected
    label = row.get("fixedLabel") if mode == "fixed" else row["label"] if mode == "plugin" else None
    assert observed == label, (sdk, row["id"], mode, observed, label)
    judgement = ("catalog" if shown else "no-catalog") if mode == "ephemeral" else classify(observed, row["label"])
    return {**data, "requests": views, "label": observed, "judgement": judgement}


def evaluate(results):
    for batch in results.values():
        assert len(batch) == len(CASES) * len(MODES)
        controls = {entry["id"]: entry["requests"] for entry in batch if entry["mode"] == "control"}
        for name in ("ready-en", "unknown-locale", "language-switch", "withheld"):
            assert controls[name] == controls["ready-ja"]
    rows = []
    for index, case in enumerate(CASES):
        start = index * len(MODES)
        for i, mode in enumerate(MODES):
            item = {}
            sizes = {}
            for sdk, batch in results.items():
                actual = batch[start + i]
                viewed = inspect(case, mode, actual, batch[start]["requests"], sdk)
                if item:
                    assert item == viewed
                item = viewed
                sizes[sdk] = [len(compact(request).encode()) for request in actual["requests"]]
            rows.append({**item, "bytes": sizes})
    summary = {}
    for mode in MODES:
        group = [row for row in rows if row["mode"] == mode]
        requests = [request for row in group for request in row["requests"]]
        summary[mode] = {
            "judgements": dict(Counter(row["judgement"] for row in group)),
            "calls": len(requests),
            "reads": sum(len(row["reads"]) for row in group),
            "storedReads": sum(row["storedReads"] for row in group),
            "labelOccurrences": sum(compact(request).count(label) for request in requests for label in LABELS),
            "bytes": {sdk: sum(sum(row["bytes"][sdk]) for row in group) for sdk in results},
        }
    return {"summary": summary, "observations": rows}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("work", type=Path)
    parser.add_argument("--write", action="store_true")
    args = parser.parse_args()
    results = evaluate(run(args.work.resolve()))
    report = HERE / "results.json"
    if args.write:
        report.write_text(json.dumps(results, ensure_ascii=False, indent=2) + "\n")
    else:
        assert results == json.loads(report.read_text()), "Observed results differ from the recorded run"
    print(json.dumps(results["summary"], ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
