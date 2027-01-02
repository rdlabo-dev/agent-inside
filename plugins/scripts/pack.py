"""Build isolated calculator engines and one public npm entry point."""

import json
import os
import shutil
import subprocess
import sys
import tarfile
from pathlib import Path
from string import Template
from zipfile import BadZipFile, ZipFile

HERE = Path(__file__).resolve().parents[1]
ROOT = HERE.parent
RUNTIME = HERE / "runtime"
BIN = ROOT / "node_modules/.bin"


def run(*args, cwd, env=None, capture=False):
    result = subprocess.run(args, cwd=cwd, env=env, check=True, text=True, stdout=subprocess.PIPE if capture else None)
    return result.stdout


def npm_package(plugins, stage, name):
    """Keep each engine in its own module so bundlers can drop unused calculators."""
    package = stage / name
    source = package / "src"
    exports = []
    for plugin, wasm in plugins.items():
        folder = source / plugin.name
        shutil.copytree(plugin / "sdk/typescript", folder)
        shared = folder / "_runtime"
        shutil.copytree(HERE / "sdk/typescript", shared)
        shutil.copyfile(wasm / "engine.d.ts", shared / "engine.d.ts")
        (shared / "binary.d.ts").write_text("export default function decode(): Uint8Array<ArrayBuffer>;\n")
        exports.append(f"export * from './{plugin.name}/index.js';")
    (source / "index.ts").write_text("\n".join(exports))
    core = json.loads((ROOT / "sdk/typescript/core/package.json").read_text())
    manifest = {
        "name": f"@agent-inside/{name}",
        "version": core["version"],
        "private": True,
        "license": core["license"],
        "type": "module",
        "sideEffects": False,
        "files": ["lib", "!lib/*/_runtime/host.d.ts"],
        "exports": {".": {"types": "./lib/index.d.ts", "default": "./lib/index.js"}},
        "peerDependencies": {core["name"]: core["version"]},
    }
    (package / "package.json").write_text(json.dumps(manifest, indent=2))
    (package / "tsconfig.json").write_text(
        json.dumps(
            {
                "extends": str(ROOT / "tsconfig.json"),
                "compilerOptions": {"rootDir": "src", "outDir": "lib"},
                "include": ["src"],
            }
        )
    )
    run(BIN / "tsc", "-p", ".", cwd=package)
    for plugin, wasm in plugins.items():
        run("node", HERE / "scripts/pack-wasm.mjs", wasm, package / "lib" / plugin.name / "_runtime", cwd=package)
    notices = (RUNTIME / "WASM-NOTICES").read_text(encoding="utf-8")
    (package / "LICENSE").write_text(notices + "\n" + (ROOT / "LICENSE").read_text(), encoding="utf-8")
    env = dict(os.environ, npm_config_cache=str(stage / ".npm"))
    run("npm", "pack", "--ignore-scripts", "--offline", "--silent", cwd=package, env=env)
    (archive,) = package.glob("*.tgz")
    check_archive(archive, [ROOT, Path.home()])
    print(name, "npm bytes", archive.stat().st_size)
    return archive


def python(plugin, stage, out, env):
    source = HERE / "sdk/python"
    version = run("node", "scripts/version.mjs", cwd=ROOT, capture=True).strip()
    module = "agent_inside_" + plugin.name.replace("-", "_")
    package = stage / "python"
    shutil.copytree(plugin / "sdk/python", package / module, ignore=shutil.ignore_patterns("__pycache__"))
    (package / module / "py.typed").touch()
    shared = package / module / "_runtime"
    shared.mkdir()
    shutil.copyfile(source / "_types.py", shared / "_types.py")
    shutil.copyfile(source / "_host.py", shared / "__init__.py")
    shutil.copyfile(ROOT / "LICENSE", package / "LICENSE")
    template = Template((source / "pyproject.toml.in").read_text())
    manifest = os.path.relpath(RUNTIME / "Cargo.toml", package)
    (package / "pyproject.toml").write_text(
        template.substitute(slug=plugin.name, module=module, version=version, manifest=manifest)
    )
    run(
        sys.executable,
        "-m",
        "maturin",
        "build",
        "--release",
        "--locked",
        "--compression-level",
        "9",
        "-i",
        sys.executable,
        "-o",
        out,
        cwd=package,
        env=env,
    )


def check_archive(path, forbidden):
    def check(name, data):
        if any(os.fsencode(source) in data for source in forbidden):
            raise RuntimeError(f"Local path in {path.name} / {name}")

    if path.suffix == ".tgz":
        with tarfile.open(path, "r:gz") as archive:
            for item in archive:
                if item.isfile():
                    check(item.name, archive.extractfile(item).read())
    else:
        with ZipFile(path) as archive:
            for name in archive.namelist():
                check(name, archive.read(name))


def build(plugin, stage, target):
    """Share only Cargo's build cache. Every package has its own code, types and native module."""
    stage.mkdir()
    env = dict(
        os.environ,
        CARGO_TARGET_DIR=str(target),
        PYO3_PYTHON=sys.executable,
        AGENT_INSIDE_CALCULATOR=str(plugin / "runtime"),
    )
    registry = Path(os.environ.get("CARGO_HOME", Path.home() / ".cargo"))
    env["CARGO_ENCODED_RUSTFLAGS"] = "\x1f".join(
        f"--remap-path-prefix={path}={stable}"
        for source, stable in [(registry, "/cargo"), (ROOT, "/source"), (target, "/build")]
        for path in dict.fromkeys([source, source.resolve()])
    )
    run("rustfmt", "--edition", "2024", "--check", plugin / "runtime/mod.rs", cwd=RUNTIME)
    run("cargo", "clippy", "--locked", "--all-targets", "--all-features", "--", "-D", "warnings", cwd=RUNTIME, env=env)
    run("cargo", "test", "--locked", cwd=RUNTIME, env=env)
    wasm = stage / "wasm"
    triple = "wasm32-unknown-unknown"
    run("cargo", "build", "--locked", "--release", "--target", triple, cwd=RUNTIME, env=env)
    run(
        "wasm-bindgen",
        "--target",
        "web",
        "--omit-default-module-path",
        "--out-name",
        "engine",
        "--out-dir",
        wasm,
        target / triple / "release/calculator_plugins.wasm",
        cwd=RUNTIME,
        env=env,
    )
    raw = wasm / "raw.wasm"
    binary = wasm / "engine_bg.wasm"
    binary.rename(raw)
    run(
        BIN / "wasm-opt",
        raw,
        "--enable-bulk-memory",
        "--enable-multivalue",
        "--enable-sign-ext",
        "--enable-nontrapping-float-to-int",
        "--enable-reference-types",
        "--strip-debug",
        "--strip-producers",
        "-Oz",
        # Restructure control flow before merging similar functions. Reorder
        # after convergence so frequently called functions get short indices.
        "--flatten",
        "--rereloop",
        "-Oz",
        "--merge-similar-functions",
        "-Oz",
        "--converge",
        "--reorder-functions",
        "-o",
        binary,
        cwd=RUNTIME,
    )
    run("node", HERE / "test/equivalence.mjs", wasm, plugin / "test/cases.json", cwd=stage)
    out = stage / "packages"
    out.mkdir()
    python(plugin, stage, out, env)
    (wheel,) = out.glob("*.whl")
    check_archive(wheel, [ROOT, target, Path.home()])
    print(
        plugin.name,
        "bytes",
        "Wasm",
        binary.stat().st_size,
        "Python",
        wheel.stat().st_size,
        flush=True,
    )
    return wasm, wheel


def owned(path):
    """A matching filename alone is insufficient to replace an existing file."""
    if path.is_symlink() or not path.is_file():
        return False
    slug = path.parent.name
    try:
        if path.name.startswith(f"agent-inside-{slug}-") and path.suffix == ".tgz":
            with tarfile.open(path, "r:gz") as archive:
                files = set(archive.getnames())
                if "package/lib/index.js" in files and any(f.endswith("/_runtime/engine.js") for f in files):
                    manifest = archive.extractfile("package/package.json")
                    return manifest is not None and json.load(manifest).get("name") == f"@agent-inside/{slug}"
                return {
                    "package/lib/_runtime/host.js",
                    "package/lib/_runtime/engine.js",
                    "package/lib/_runtime/binary.js",
                } <= files
        module = "agent_inside_" + slug.replace("-", "_")
        if path.name.startswith(module + "-") and path.suffix == ".whl":
            with ZipFile(path) as archive:
                return {f"{module}/_runtime/__init__.py", f"{module}/_runtime/_calculators.abi3.so"} <= set(
                    archive.namelist()
                )
    except (tarfile.TarError, BadZipFile, EOFError, OSError, KeyError, ValueError, AttributeError):
        return False
    return False


def save(packages, destination, *, full):
    """A targeted build must never retire another calculator."""
    if destination.is_symlink():
        raise FileExistsError(destination)
    destination.mkdir(exist_ok=True)
    folders = {destination / p.name for p in packages}
    if full:
        folders.update(p for p in destination.iterdir() if p.is_dir() and not p.is_symlink())
    for folder in folders:
        if folder.is_symlink():
            raise FileExistsError(folder)
        folder.mkdir(exist_ok=True)
    previous = {p for folder in folders for p in folder.iterdir() if owned(p)}
    incoming = {destination / plugin.name / src.name: src for plugin, pair in packages.items() for src in pair}
    for path in incoming.keys() - previous:
        if path.exists() or path.is_symlink():
            raise FileExistsError(path)
    for path, source in incoming.items():
        source.replace(path)
    for path in previous - incoming.keys():
        path.unlink()
