import csv
import gzip
import json
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

from tau.unions import projections

base = Path("../../..").resolve()
env = dict(os.environ, CARGO_PROFILE_RELEASE_OPT_LEVEL="z", CARGO_PROFILE_RELEASE_CODEGEN_UNITS="1")


def run(*args):
    subprocess.run(args, check=True, env=env)


def ordered(x):
    if isinstance(x, list):
        return list(map(ordered, x))
    if not isinstance(x, dict):
        return x
    return {
        k: ([[a, ordered(b)] for a, b in v.items()] if k == "properties" and isinstance(v, dict) else ordered(v))
        for k, v in x.items()
    }


def probe(d, arm):
    src = (base / "runtime/src/lib.rs").read_text()
    renderer = Path("../renderer.rs").read_text()
    if arm == "U":
        renderer = Path("union.rs").read_text()
    if arm in "IJKH":
        renderer = (
            renderer.replace("mode >= b'C'", str(arm in "HK").lower())
            .replace("MODE != b'A'", str(arm == "J").lower())
            .replace("MODE == b'E'", str(arm != "H").lower())
        )
    if arm != "Current":
        (d / "src/renderer.rs").write_text(renderer)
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
    values = subprocess.check_output(
        ["node", "--expose-gc", "bench.mjs", str(out / "turn.js"), arm, str(d / "union.json")], text=True
    )
    raw = wasm.read_bytes()
    return [
        len(raw),
        len(gzip.compress(raw, mtime=0)),
        len(renderer.splitlines()) if arm != "Current" else 0,
        *json.loads(values),
    ]


with tempfile.TemporaryDirectory(prefix="notation633-cost-") as tmp:
    d = Path(tmp) / "runtime"
    shutil.copytree(base / "runtime", d, ignore=shutil.ignore_patterns("target"))
    catalog = json.loads(Path(sys.argv[1]).read_text())
    (d / "union.json").write_text(
        json.dumps(
            [
                [ordered(v["schema"]), projections(v["schema"])["U2"]]
                for tools in catalog.values()
                for v in tools.values()
            ]
        )
    )
    with open("results/size.csv", "w", newline="") as f:
        w = csv.writer(f, lineterminator="\n")
        w.writerow(["arm", "wasm", "gzip", "source_lines", "n", "median_us", "retained_bytes", "delta", "gzip_delta"])
        for arm in ["Current", *"ABHCIJKEDU"]:
            values = probe(d, arm)
            if arm == "Current":
                baseline = values
            w.writerow([arm, *values, values[0] - baseline[0], values[1] - baseline[1]])
            f.flush()
