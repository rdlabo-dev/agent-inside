"""Build local calculator archives, separate from the SDK's release outputs."""

import base64
import json
import os
import shutil
import subprocess
import sys
import tarfile
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import BadZipFile, ZipFile

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
SOURCE = HERE / "package"


def factories(plugins, js, py):
    """Each reviewed directory contributes one public factory in each language."""
    exports, names = [], []
    js_owners = {}
    for plugin in plugins:
        slug = plugin.name.split("@")[0]
        name = slug.replace("-", "_")
        head, *words = slug.split("-")
        camel = head + "".join(part.capitalize() for part in words)
        if not name.isidentifier() or name in names:
            raise ValueError(f"Invalid or duplicate factory for {plugin.name}")
        if camel in js_owners:
            raise ValueError(f"Duplicate JavaScript factory {camel} for {js_owners[camel]} and {plugin.name}")
        js_owners[camel] = plugin.name
        names.append(name)
        shutil.copyfile(plugin / "plugin.py", py / f"plugin_{name}.py")
        shutil.copyfile(plugin / "plugin.mjs", js / f"plugin_{slug}.js")
        shutil.copyfile(plugin / "plugin.d.ts", js / f"plugin_{slug}.d.ts")
        exports.append(f"export {{ {camel} }} from './plugin_{slug}.js';\n")
    (js / "index.js").write_text("".join(exports))
    (js / "index.d.ts").write_text("".join(exports))
    imports = "".join(f"from .plugin_{name} import {name}\n" for name in names)
    (py / "__init__.py").write_text(imports + f"__all__ = {names!r}\n")
    (py / "py.typed").touch()


def build_packages(project, env, packages):
    packages.mkdir()
    dist = project / "dist"
    plugins = sorted(folder for folder in (project / "plugins").iterdir() if folder.is_dir())
    with TemporaryDirectory(dir=dist) as directory:
        stage = Path(directory)
        js = stage / "npm"
        py = stage / "agent_inside_plugins"
        js.mkdir()
        py.mkdir()
        factories(plugins, js, py)
        for folder in (js, stage):
            shutil.copyfile(ROOT / "LICENSE", folder / "LICENSE")
        shutil.copyfile(SOURCE / "_host.py", py / "_host.py")
        shutil.copyfile(SOURCE / "pyproject.toml", stage / "pyproject.toml")
        # With no registered calculators, only build the native fixture for install().
        out = packages if plugins else stage
        subprocess.run(
            [sys.executable, "-m", "maturin", "build", "--release", "--locked", "-i", sys.executable, "-o", out],
            check=True,
            env=env,
            cwd=stage,
        )
        (wheel,) = out.glob("agent_inside_plugins-*.whl")
        with ZipFile(wheel) as archive:
            for name in archive.namelist():
                data = archive.read(name)
                if any(os.fsencode(path) in data for path in (Path.home(), ROOT)):
                    raise RuntimeError(f"Local path in wheel file {name}")
            (dist / "_calculators.abi3.so").write_bytes(archive.read("agent_inside_plugins/_calculators.abi3.so"))
        if not plugins:
            return
        manifest = json.loads((project / "package.json").read_text())
        manifest["exports"] = {".": {"types": "./index.d.ts", "default": "./index.js"}}
        manifest["peerDependencies"] = {"@agent-inside/core": "*"}
        (js / "package.json").write_text(json.dumps(manifest))
        shutil.copyfile(SOURCE / "host.mjs", js / "host.mjs")
        shutil.copyfile(dist / "engine.js", js / "engine.js")
        binary = base64.b64encode((dist / "engine_bg.wasm").read_bytes()).decode("ascii")
        (js / "binary.js").write_text(f"export default '{binary}';\n")
        subprocess.run(
            ["npm", "pack", "--ignore-scripts", "--offline", "--cache", stage / ".npm", "--pack-destination", out],
            cwd=js,
            check=True,
        )


def check_packages(project, packages, expected):
    """Install only local archives and replay the same SDK journeys using the public hook."""
    dist = project / "dist"
    (tarball,) = packages.glob("agent-inside-plugins-*.tgz")
    (wheel,) = packages.glob("agent_inside_plugins-*.whl")
    with TemporaryDirectory(dir=dist) as directory:
        app = Path(directory)
        tests = app / "tests"
        tests.mkdir()
        (app / "dist").mkdir()
        shutil.copyfile(dist / "panel.json", app / "dist/panel.json")
        shutil.copyfile(project / "calculators.py", app / "calculators.py")
        for file in ["sdk.mjs", "sdk.py", "contract.py", "installed.mjs", "installed.py", "installed.mts"]:
            shutil.copyfile(project / "tests" / file, tests / file)
        # A separate package boundary prevents npm self-reference to the source install() harness.
        (app / "package.json").write_text('{"name":"consumer","private":true,"type":"module"}')
        env = dict(os.environ, PYTHONPATH=str(app), npm_config_cache=str(app / ".npm"), UV_NO_CACHE="1")
        env.pop("NODE_PATH", None)

        def run(*command, capture=False):
            result = subprocess.run(
                command, check=True, cwd=app, env=env, text=True, stdout=subprocess.PIPE if capture else None
            )
            return result.stdout

        run(
            "npm",
            "install",
            "--ignore-scripts",
            "--offline",
            "--no-audit",
            "--no-fund",
            "--no-save",
            tarball,
            ROOT / "sdk/typescript/core",
            ROOT / "node_modules/zod",
        )
        run("uv", "pip", "install", "--offline", "--python", sys.executable, "--no-deps", "--target", app, wheel)
        run(
            ROOT / "node_modules/.bin/tsc",
            "--strict",
            "--noEmit",
            "--target",
            "es2023",
            "--module",
            "nodenext",
            "tests/installed.mts",
        )
        run(
            ROOT / "node_modules/.bin/esbuild",
            "tests/installed.mts",
            "--bundle",
            "--platform=browser",
            "--format=esm",
            "--outfile=browser.mjs",
        )
        installed = json.loads(run("node", "tests/installed.mjs", capture=True))
        assert installed == json.loads(run(sys.executable, "-B", "tests/installed.py", capture=True))
        assert installed["single"] == installed["record"]
        # The old model wrapper did not attach the originating field description.
        descriptions = {row[0]: row[3] for row in json.loads((dist / "panel.json").read_text())["cases"]}
        assert installed["single"] == [
            [case, ids, [dict(note, description=descriptions[case]) for note in notes], *counts]
            for case, ids, notes, *counts in expected
        ]
        assert len(installed["list"]) == len(expected)
        (dist / "installed-observations.json").write_text(
            json.dumps(installed, ensure_ascii=False, separators=(",", ":"))
        )
        for file, command in [("test.mjs", ["node"]), ("test.py", [sys.executable, "-B"])]:
            for test in sorted((project / "plugins").glob(f"*/{file}")):
                shutil.copyfile(test, app / file)
                run(*command, file)
        print("Installed archives match the scripted panel", tarball.name, wheel.name)


def calculator_archive(path):
    # Older builds have no ownership manifest. A filename alone is insufficient.
    if path.is_symlink() or not path.is_file():
        return False
    try:
        if path.match("agent-inside-plugins-*.tgz"):
            with tarfile.open(path, "r:gz") as archive:
                return {"package/host.mjs", "package/binary.js", "package/engine.js"} <= set(archive.getnames())
        if path.match("agent_inside_plugins-*.whl"):
            with ZipFile(path) as archive:
                return {"agent_inside_plugins/_host.py", "agent_inside_plugins/_calculators.abi3.so"} <= set(
                    archive.namelist()
                )
    except (tarfile.TarError, BadZipFile, EOFError, OSError):
        return False
    return False


def publish_packages(staged, destination):
    """Expose the verified set, including an empty build, without removing unrelated files."""
    if destination.is_symlink():
        raise FileExistsError(destination)
    destination.mkdir(exist_ok=True)
    previous = {p for p in destination.iterdir() if calculator_archive(p)}
    incoming = {destination / p.name: p for p in staged.iterdir()}
    for path in incoming.keys() - previous:
        if path.exists() or path.is_symlink():
            raise FileExistsError(path)
    for path, source in incoming.items():
        source.replace(path)
    for path in previous - incoming.keys():
        path.unlink()
