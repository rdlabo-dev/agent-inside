import csv
import gzip
import os
import shutil
import subprocess
import tempfile
from pathlib import Path

base = Path("../..").resolve()
env = dict(os.environ, CARGO_PROFILE_RELEASE_OPT_LEVEL="z", CARGO_PROFILE_RELEASE_CODEGEN_UNITS="1")


def run(*args):
    subprocess.run(args, check=True, env=env)


def measure(d, arm):
    src = (base / "runtime/src/lib.rs").read_text()
    if arm != "current":
        src = "mod renderer;\n" + src.replace(
            'format!("{description}\\nOutput: {output}")',
            """format!("{description}\\nOutput: {}",renderer::render::<b'ARM'>(output))""".replace("ARM", arm),
        )
        assert "renderer::render" in src
    (d / "src/lib.rs").write_text(src)
    run(
        "cargo",
        "build",
        "--quiet",
        "--locked",
        "--offline",
        "--release",
        "--manifest-path",
        d / "Cargo.toml",
        "--target",
        "wasm32-unknown-unknown",
    )
    out = d / "out"
    run(
        "wasm-bindgen",
        "--target",
        "web",
        "--out-name",
        "turn",
        "--out-dir",
        out,
        d / "target/wasm32-unknown-unknown/release/inside_turn.wasm",
    )
    wasm = out / "turn_bg.wasm"
    run(
        base / "node_modules/.bin/wasm-opt",
        wasm,
        "--enable-bulk-memory",
        "--enable-multivalue",
        "--enable-sign-ext",
        "--enable-nontrapping-float-to-int",
        "--enable-reference-types",
        "--strip-debug",
        "--strip-producers",
        "-O1",
        "-o",
        wasm,
    )
    run("node", base / "scripts/package-turn.mjs", out)
    if arm != "current":
        script = """import {loadTurn} from 'BINDINGS';
import {fixtures} from './fixtures.mjs';
import {format} from './format.mjs';
import assert from 'node:assert/strict';
for(const task of fixtures())for(const d of task.defs){
  assert.equal(loadTurn().describe('tool',JSON.stringify(d.root)),'tool\\nOutput: '+format(d.root,'ARM'));
}
""".replace("BINDINGS", (out / "turn.js").as_uri()).replace("ARM", arm)
        run("node", "--input-type=module", "-e", script)
    return [
        size
        for path in [wasm, out / "turn.js"]
        for size in [path.stat().st_size, len(gzip.compress(path.read_bytes(), mtime=0))]
    ]


with tempfile.TemporaryDirectory(prefix="notation-wasm-") as tmp:
    d = Path(tmp) / "runtime"
    shutil.copytree(base / "runtime", d, ignore=shutil.ignore_patterns("target"))
    shutil.copy("renderer.rs", d / "src")
    baseline = measure(d, "current")
    with open("results/size.csv", "w", newline="") as f:
        w = csv.writer(f, lineterminator="\n")
        w.writerow(
            [
                "arm",
                "wasm",
                "wasm_gzip",
                "inline_js",
                "inline_gzip",
                "delta_wasm",
                "delta_wasm_gzip",
                "delta_inline",
                "delta_inline_gzip",
            ]
        )
        w.writerow(["current", *baseline, 0, 0, 0, 0])
        for arm in "ABCDE":
            sizes = measure(d, arm)
            w.writerow([arm, *sizes, *[x - y for x, y in zip(sizes, baseline)]])
