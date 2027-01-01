"""Run against an existing packaged SDK installation. No install, build or live API."""

import argparse
import json
import os
import shutil
import subprocess
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent


def verify(work: Path, record: bool):
    app = work / "apps/main"
    py = work / "main/.venv/bin/python"
    with tempfile.TemporaryDirectory(prefix="ownership-inputs-", dir=app) as name:
        tmp = Path(name)
        for path in HERE.iterdir():
            if path.suffix in {".ts", ".py", ".mjs"} or path.name == "fixtures.json":
                shutil.copyfile(path, tmp / path.name)
        env = dict(
            os.environ,
            PYTHONPATH=os.pathsep.join([str(app), str(work / "mypy")]),
            PYTHONDONTWRITEBYTECODE="1",
            MYPY_CACHE_DIR=str(tmp / ".mypy_cache"),
            TMPDIR=name,
            NODE_DISABLE_COMPILE_CACHE="1",
        )
        env.pop("NODE_PATH", None)

        def run(*args):
            result = subprocess.run(args, check=False, env=env, cwd=tmp, stdout=subprocess.PIPE, text=True, timeout=100)
            if result.returncode:
                print(result.stdout)
                result.check_returncode()
            return result.stdout

        run(
            work / "main/node_modules/.bin/tsc",
            "--strict",
            "--target",
            "ES2023",
            "--module",
            "NodeNext",
            "--noEmit",
            "--skipLibCheck",
            "--allowImportingTsExtensions",
            "--types",
            "node",
            "stock.ts",
            "apps.ts",
            "controls.ts",
        )
        run(
            py,
            "-B",
            "-m",
            "mypy",
            "--no-incremental",
            "--check-untyped-defs",
            "stock.py",
            "apps.py",
            "controls.py",
        )
        ts = json.loads(run("node", "test.mjs"))
        python = json.loads(run(py, "-B", "test.py"))
        assert ts["rows"] == python["rows"], (ts["rows"], python["rows"])
        fixtures = json.loads((HERE / "fixtures.json").read_text())
        assert [r["id"] for r in ts["rows"]] == [c["id"] for c in fixtures["cases"]]
        result = {
            "versions": {"typescript": ts["version"], "python": python["version"]},
            "quantitySchemas": {"typescript": ts["schemas"], "python": python["schemas"]},
            "observations": ts["rows"],
        }
        path = HERE / "results.json"
        if record:
            path.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n")
        else:
            assert json.loads(path.read_text()) == result, "Observed results differ from results.json"
    assert not tmp.exists()
    print(f"{len(result['observations'])} cases per SDK, outcomes agree. TypeScript and Python checks passed.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("work", type=Path)
    parser.add_argument("--record", action="store_true", help="Save verified observations for this installation.")
    options = parser.parse_args()
    verify(options.work.resolve(), options.record)
