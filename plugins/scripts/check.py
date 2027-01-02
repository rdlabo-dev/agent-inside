"""Exercise separate calculator packages through the installed SDKs."""

import json
import keyword
import os
import re
import shutil
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

from columns import columns, siblings
from pack import BIN, HERE, ROOT, RUNTIME, build, npm_package, run, save

OFFICIAL = HERE / "calculators"
PROBE = HERE / "test/zero-probe"
OUT = HERE / "dist"


def validate(plugin):
    """Catch incomplete contributions before native builds or test discovery."""
    name = plugin.name
    if not re.fullmatch(r"[a-z][a-z0-9]*(?:-[a-z0-9]+)*", name) or keyword.iskeyword(name.replace("-", "_")):
        raise ValueError(f"Invalid calculator name: {name}")
    if (ROOT / "sdk/typescript" / name / "package.json").is_file():
        raise ValueError(f"{name} is already an SDK package")
    for required in (
        "runtime/mod.rs",
        "sdk/typescript/index.ts",
        "sdk/python/__init__.py",
        "test/cases.json",
        "test/typescript.mts",
        "test/python.py",
    ):
        if not (plugin / required).is_file():
            raise ValueError(f"Missing {plugin / required}")
    for source in plugin.rglob("*"):
        if not source.is_file() or "__pycache__" in source.parts:
            continue
        path = source.relative_to(plugin)
        if (
            source.name.endswith(".d.ts")
            or (source.suffix == ".rs" and path.parts[0] != "runtime")
            or (source.suffix == ".ts" and path.parts[:2] != ("sdk", "typescript"))
            or (source.suffix == ".py" and path.parts[:2] != ("sdk", "python") and path.parts[0] != "test")
            or (source.suffix in (".mts", ".js", ".mjs", ".json") and path.parts[0] != "test")
        ):
            raise ValueError(f"Unexpected calculator source: {source}")


def plan(plugins):
    """Use the same expectations for Node, browser and Python consumers."""
    ids, cases, choices = [], [], []
    for folder in plugins:
        ids.append(folder.name)
        competing = folder / "test/choices.json"
        if competing.is_file():
            for question, fields, expected in json.loads(competing.read_text()):
                field = next(iter(fields))
                description, value = fields.pop(field)
                assert fields and (expected is None or expected[0] == field or expected[0] in fields)
                choices.append([folder.name, question, field, description, [json.dumps(value)], expected, fields])
        rows = json.loads((folder / "test/cases.json").read_text())
        assert any(row[-1] is None for row in rows) and any(row[-1] for row in rows), folder
        for name, question, field, label, tokens, expected in rows:
            if expected is not None:
                assert tokens and expected[0] == folder.name and len(expected) == len(tokens) + 1, name
            cases.append([name, question, field, label, tokens, expected])
    assert len({r[0] for r in cases}) == len(cases)
    setups = [[]] + [[name] for name in ids]
    if len(ids) > 1:
        setups.extend([ids, ids[::-1]])
    return dict(ids=ids, cases=cases, choices=choices, setups=setups)


def imports(app, ids):
    js, py = [], []
    for i, slug in enumerate(ids):
        head, *words = slug.split("-")
        camel = head + "".join(part.capitalize() for part in words)
        snake = slug.replace("-", "_")
        package = slug if slug == PROBE.name else "plugins"
        js.append(f"import {{ {camel} as make{i} }} from '@agent-inside/{package}';")
        py.append(f"from agent_inside_{snake} import {snake} as make{i}")
    names = ", ".join(f"make{i}" for i in range(len(ids)))
    js.append(f"export const factories = [{names}] as const;")
    py.append(f"factories = ({names},)")
    (app / "tests/factories.mts").write_text("\n".join(js))
    (app / "tests/factories.py").write_text("\n".join(py))


def verify(app, plugins, env, examples=False):
    panel = plan(plugins)
    panel["columns"] = columns(panel["ids"], ROOT / "test/read-facts.json")
    panel["siblings"] = list(siblings(panel["ids"], HERE / "test/siblings.json"))
    (app / "dist/panel.json").write_text(json.dumps(panel))
    imports(app, panel["ids"])
    tsc = [
        BIN / "tsc",
        "--strict",
        "--noEmit",
        "--allowImportingTsExtensions",
        "--resolveJsonModule",
        "--target",
        "es2023",
        "--module",
        "nodenext",
    ]
    if examples:
        for plugin in plugins:
            shutil.copyfile(plugin / "test/typescript.mts", app / "example.mts")
            shutil.copyfile(plugin / "test/python.py", app / "example.py")
            declarations = sorted(
                (app / "node_modules/@agent-inside" / (plugin.name if plugin == PROBE else "plugins") / "lib").rglob(
                    "*.d.ts"
                )
            )
            assert declarations, plugin.name
            run(*tsc, "example.mts", *declarations, cwd=app, env=env)
            run("node", "example.mts", cwd=app, env=env)
            run(sys.executable, "-B", "example.py", cwd=app, env=env)
    run(*tsc, "--skipLibCheck", "tests/installed.mts", cwd=app, env=env)
    run(
        BIN / "esbuild",
        "tests/installed.mts",
        "--bundle",
        "--platform=browser",
        # Exercise the embedded decoder even when Node runs this bundle.
        "--define:globalThis.process=undefined",
        "--format=esm",
        "--outfile=browser.mjs",
        "--metafile=bundle.json",
        cwd=app,
        env=env,
    )
    # Unused factories must not pull their embedded Wasm into the browser app.
    inputs = json.loads((app / "bundle.json").read_text())["outputs"]["browser.mjs"]["inputs"]
    engines = {Path(path).parent.parent.name for path in inputs if path.endswith("/_runtime/binary.js")}
    assert engines == set(panel["ids"]), (engines, panel["ids"])
    js = json.loads(run("node", "tests/installed.mjs", cwd=app, env=env, capture=True))
    py = json.loads(run(sys.executable, "-B", "tests/installed.py", cwd=app, env=env, capture=True))
    assert js == py
    assert js["single"] == js["record"]
    keys = [(row[0], setting) for row in panel["cases"] for setting in panel["setups"][1:]]
    for mode in ("single", "record", "list"):
        assert [(row[0], row[1]) for row in js[mode]] == keys
    print(
        "Verified",
        panel["ids"],
        len(panel["cases"]),
        "questions,",
        len(panel["choices"]),
        "competing columns,",
        len(panel["columns"]),
        "numeric and schema checks,",
        len(panel["siblings"]),
        "two-tool checks",
    )
    return js


def exercise(stage, packages, archive, probe):
    """Install a fixed SDK, add built archives and remove one without rebuilding them."""
    app = stage / "consumer"
    (app / "dist").mkdir(parents=True)
    (app / "tests").mkdir()
    for file in (HERE / "test").glob("*.*"):
        shutil.copyfile(file, app / "tests" / file.name)
    (app / "package.json").write_text('{"name":"consumer","private":true,"type":"module"}')
    env = dict(os.environ, PYTHONPATH=str(app), npm_config_cache=str(app / ".npm"), UV_NO_CACHE="1")
    env.pop("NODE_PATH", None)
    npm_flags = ["--ignore-scripts", "--offline", "--no-audit", "--no-fund", "--no-package-lock"]
    run("npm", "install", *npm_flags, ROOT / "sdk/typescript/core", ROOT / "node_modules/zod", cwd=app, env=env)
    uv = ["--offline", "--python", sys.executable, "--target", app]
    plugins = list(packages)
    official = [plugin for plugin in plugins if plugin != PROBE]
    report = {}
    if archive:
        run("npm", "install", *npm_flags, archive, cwd=app, env=env)
    for plugin, (_, wheel) in packages.items():
        if plugin == PROBE:
            run("npm", "install", *npm_flags, probe, cwd=app, env=env)
        run("uv", "pip", "install", *uv, "--no-deps", wheel, cwd=app, env=env)
        result = verify(app, [plugin], env, examples=True)
        if official and plugin == official[-1]:
            report = verify(app, official, env) if len(official) > 1 else result
    if len(plugins) > 1:
        if PROBE in packages:
            verify(app, plugins, env)
        removed = plugins[-1]
        if removed == PROBE:
            run("npm", "uninstall", *npm_flags, f"@agent-inside/{removed.name}", cwd=app, env=env)
        run("uv", "pip", "uninstall", *uv, f"agent-inside-{removed.name}", cwd=app, env=env)
        assert not (app / f"node_modules/@agent-inside/{removed.name}").exists()
        assert not (app / ("agent_inside_" + removed.name.replace("-", "_"))).exists()
        remaining = verify(app, plugins[:-1], env)
        if removed == PROBE:
            assert remaining == report
    return report


def main():
    if not __debug__ or os.environ.get("PYTHONOPTIMIZE"):
        raise RuntimeError("Enable assertions for the offline checks")
    names = sys.argv[1:]
    if names:
        if any(Path(name).name != name or not name for name in names) or len(set(names)) != len(names):
            raise ValueError("Select unique calculator directory names")
        plugins = [OFFICIAL / name for name in names]
    else:
        plugins = sorted(folder for folder in OFFICIAL.iterdir() if folder.is_dir()) + [PROBE]
    if OFFICIAL / PROBE.name in plugins or OFFICIAL / "plugins" in plugins:
        raise ValueError("Reserved calculator name")
    for plugin in plugins:
        validate(plugin)
    plan(plugins)
    OUT.mkdir(exist_ok=True)
    run("cargo", "fmt", "--check", cwd=RUNTIME)
    with TemporaryDirectory(dir=OUT) as folder:
        stage = Path(folder)
        work = stage / "sources"
        work.mkdir()
        packages = {p: build(p, work / p.name, stage / "target") for p in plugins}
        engines = {p: wasm for p, (wasm, _) in packages.items() if p != PROBE}
        # Conversion and comparison share one engine. Reserve 24 kB for SDK support.
        sizes = {p.name: (folder / "engine_bg.wasm").stat().st_size for p, (folder, _) in packages.items()}
        for name, size in sizes.items():
            limit = 50_000 if name == "measurements" else 38_000
            assert size <= limit, f"{name} Wasm grew to {size} bytes (budget {limit})"
        assert sum(sizes[p.name] for p in engines) <= 76_000, (
            f"Official calculators exceed the shared Wasm budget: {sizes}"
        )
        archive = npm_package(engines, stage, "plugins") if engines else None
        probe = npm_package({PROBE: packages[PROBE][0]}, stage, PROBE.name) if PROBE in packages else None
        report = exercise(stage, packages, archive, probe)
        if PROBE in packages:
            output = stage / "sample"
            save({PROBE: (probe, packages.pop(PROBE)[1])}, output, full=True)
            sample = output / PROBE.name
            assert len(list(sample.iterdir())) == 2
            other = sample / "agent-inside-zero-probe-other.tgz"
            other.touch()
            save({}, output, full=True)
            assert list(sample.iterdir()) == [other]
        artifacts = {plugin: [wheel] for plugin, (_, wheel) in packages.items()}
        # A partial test bundle must never replace the complete npm package.
        if archive and not names:
            artifacts[Path("plugins")] = [archive]
        save(artifacts, OUT / "packages", full=not names)
        # A checkout with only the test probe must not report stale observations.
        observations = stage / "installed-observations.json"
        observations.write_text(json.dumps(report, ensure_ascii=False, separators=(",", ":")))
        observations.replace(OUT / observations.name)


if __name__ == "__main__":
    main()
