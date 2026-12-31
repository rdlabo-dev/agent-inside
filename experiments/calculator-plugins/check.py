"""Build the private calculator package and replay the same read-only turns on both SDKs."""

import hashlib
import json
import os
import shutil
import subprocess
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

from pack import build_packages, check_packages, factories, publish_packages

HERE = Path(__file__).resolve().parent
PROBE = "zero-probe@1"


def plan(project):
    """Load independent expectations before any scripted runs."""
    ids, cases, choices = [], [], []
    for folder in sorted((project / "plugins").iterdir()):
        if not folder.is_dir():
            continue
        ids.append(folder.name)
        competing = folder / "choices.json"
        if competing.is_file():
            for question, fields, expected in json.loads(competing.read_text()):
                field = next(iter(fields))
                description, value = fields.pop(field)
                assert fields and (expected is None or expected[0] == field or expected[0] in fields)
                choices.append([folder.name, question, field, description, [json.dumps(value)], expected, fields])
        rows = json.loads((folder / "cases.json").read_text())
        assert any(row[-1] is None for row in rows) and any(row[-1] for row in rows), folder
        for name, question, field, label, tokens, expected in rows:
            if expected is not None:
                assert tokens and expected[0] == folder.name and len(expected) == len(tokens) + 1, name
            cases.append([name, question, field, label, tokens, expected])
    assert len({r[0] for r in cases}) == len(cases)
    setups = [[]] + [[name] for name in ids]
    if len(ids) > 1:
        setups.extend([ids, ids[::-1]])
    (project / "dist/panel.json").write_text(json.dumps(dict(ids=ids, cases=cases, choices=choices, setups=setups)))
    return cases, setups


def build(project, out, env, packages):
    def run(*command):
        subprocess.run(command, cwd=project, env=env, check=True)

    dest = project / "dist"
    dest.mkdir(exist_ok=True)
    run("cargo", "fmt", "--check")
    for src in sorted(project.glob("plugins/*/mod.rs")):
        run("rustfmt", "--edition", "2024", "--check", src)
    run("cargo", "clippy", "--locked", "--all-targets", "--all-features", "--", "-D", "warnings")
    run("cargo", "test", "--locked")
    target = "wasm32-unknown-unknown"
    run("cargo", "build", "--locked", "--release", "--target", target)
    run(
        "wasm-bindgen",
        "--target",
        "web",
        "--out-name",
        "engine",
        "--out-dir",
        dest,
        out / target / "release/calculator_plugins.wasm",
    )
    raw = out / "raw.wasm"
    wasm = dest / "engine_bg.wasm"
    shutil.copyfile(wasm, raw)
    run(
        HERE.parents[1] / "node_modules/.bin/wasm-opt",
        raw,
        "--enable-bulk-memory",
        "--enable-multivalue",
        "--enable-sign-ext",
        "--enable-nontrapping-float-to-int",
        "--enable-reference-types",
        "--strip-debug",
        "--strip-producers",
        "-Oz",
        "-o",
        wasm,
    )
    print("Wasm before and after -Oz", raw.stat().st_size, wasm.stat().st_size)
    build_packages(project, env, packages)
    native = dest / "_calculators.abi3.so"
    for binary in [wasm, dest / "engine.js", native]:
        data = binary.read_bytes()
        for source in [Path.home(), project, out]:
            if os.fsencode(source) in data:
                raise RuntimeError(f"Local build path in {binary.name}")
        print(binary.name, len(data), hashlib.sha256(data).hexdigest(), flush=True)
    parts = [wasm, dest / "engine.js", project / "index.mjs", project / "tests/turn.mjs"]
    print("Node + Wasm including test adapter, bytes", sum(f.stat().st_size for f in parts), flush=True)
    return raw


def verify(project, raw, packages, probe=False):
    def run(*args, capture=False):
        result = subprocess.run(
            args,
            cwd=project,
            env=dict(os.environ, PYTHONPATH="."),
            check=True,
            text=True,
            stdout=subprocess.PIPE if capture else None,
        )
        return result.stdout

    cases, setups = plan(project)
    run("node", "tests/equivalence.mjs", raw)
    tests = ["tests/embed.test.mjs"]
    if probe:
        tests.append("tests/boundary.test.mjs")
        run(sys.executable, "-B", "tests/boundary.py")
    run("node", "--test", *tests)
    run(sys.executable, "-B", "tests/contract.py")
    js = json.loads(run("node", "tests/sdk.mjs", capture=True)) if cases else []
    py = json.loads(run(sys.executable, "-B", "tests/sdk.py", capture=True)) if cases else []
    assert js == py
    assert [(r[0], r[1]) for r in js] == [(row[0], setup) for row in cases for setup in setups[1:]]
    for setup in setups[1:]:
        rows = [r for r in js if r[1] == setup]
        print(
            setup,
            len(rows),
            "cases,",
            sum(bool(r[2]) for r in rows),
            "with notes,",
            sum(len(r[2]) for r in rows),
            "facts,",
            sum(r[3] for r in rows),
            "reads,",
            sum(r[4] for r in rows),
            "scripted calls",
        )
    payload = json.dumps(js, ensure_ascii=False, separators=(",", ":"))
    (project / "dist/observations.json").write_text(payload)
    if cases:
        check_packages(project, packages, js)
    print("Matching active rows", len(js), "SHA256", hashlib.sha256(payload.encode()).hexdigest(), flush=True)


def check_factory_collision(stage):
    # Both directories export zeroProbe in JS, but their Python names differ.
    probe = HERE / "tests" / PROBE
    other = stage / "zero--probe@1"
    shutil.copytree(probe, other)
    try:
        factories([probe, other], stage, stage)
    except ValueError as error:
        assert all(name in str(error) for name in ("zeroProbe", probe.name, other.name))
    else:
        raise AssertionError("Generated duplicate JavaScript exports")


def main():
    if not __debug__ or os.environ.get("PYTHONOPTIMIZE"):
        raise RuntimeError("Enable assertions for the offline checks")
    root = HERE / "dist"
    root.mkdir(exist_ok=True)
    with TemporaryDirectory(dir=root) as directory:
        stage = Path(directory)
        check_factory_collision(stage)
        target = stage / "target"
        registry = Path(os.environ.get("CARGO_HOME", Path.home() / ".cargo"))
        env = dict(os.environ, CARGO_TARGET_DIR=str(target), PYO3_PYTHON=sys.executable)
        env["CARGO_ENCODED_RUSTFLAGS"] = "\x1f".join(
            f"--remap-path-prefix={path}={stable}"
            for source, stable in [(registry, "/cargo"), (HERE, "/package"), (stage, "/build")]
            for path in dict.fromkeys([source, source.resolve()])
        )
        packages = stage / "packages"
        raw = build(HERE, target, env, packages)
        verify(HERE, raw, packages)
        # Rebuild separately with one extra folder, exactly as an author would add it.
        copy = stage / "experiments/calculator-plugins"
        copy.mkdir(parents=True)
        runtime = stage / "runtime/src"
        runtime.mkdir(parents=True)
        for name in ["decimal.rs", "plugin_id.rs"]:
            shutil.copyfile(HERE.parents[1] / "runtime/src" / name, runtime / name)
        for name in ["Cargo.toml", "Cargo.lock", "build.rs", "package.json", "index.mjs", "calculators.py"]:
            shutil.copyfile(HERE / name, copy / name)
        for name in ["src", "tests", "plugins"]:
            shutil.copytree(HERE / name, copy / name)
        shutil.copytree(HERE / "tests" / PROBE, copy / "plugins" / PROBE)
        probe_packages = stage / "probe-packages"
        raw = build(copy, target, env, probe_packages)
        verify(copy, raw, probe_packages, probe=True)

        # Rebuilding with no calculators must retire both archives, leaving other files alone.
        output = copy / "dist/packages"
        publish_packages(probe_packages, output)
        assert len(list(output.iterdir())) == 2
        other = output / "agent-inside-plugins-manual.tgz"
        other.touch()
        publish_packages(probe_packages, output)  # The staging directory is now empty.
        assert list(output.iterdir()) == [other]

        publish_packages(packages, root / "packages")


if __name__ == "__main__":
    main()
