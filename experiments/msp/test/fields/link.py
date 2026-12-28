"""Size and ABI probe in a private copy. Do not install or patch the SDK."""

import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path("../..").resolve()
OUT = Path("dist/link").resolve()
RUNTIME = OUT / "runtime"


def run(*cmd, **env):
    subprocess.run(cmd, cwd=RUNTIME, env={**os.environ, **env}, check=True)


def build(name):
    folder = OUT / name
    run(
        "cargo",
        "build",
        "--locked",
        "--offline",
        "--release",
        "--target",
        "wasm32-unknown-unknown",
        CARGO_PROFILE_RELEASE_OPT_LEVEL="z",
        CARGO_PROFILE_RELEASE_CODEGEN_UNITS="1",
    )
    run(
        "wasm-bindgen",
        "--target",
        "web",
        "--out-name",
        "turn",
        "--out-dir",
        folder,
        "target/wasm32-unknown-unknown/release/inside_turn.wasm",
    )
    run("node", ROOT / "scripts/package-turn.mjs", folder)
    return {p: (folder / p).stat().st_size for p in ("turn_bg.wasm", "turn.js", "turn.worker.js")}


def add(path, head, methods):
    target = RUNTIME / "src" / path
    text = target.read_text()
    anchor = "impl Turn {"
    assert anchor in text
    target.write_text(head + text.replace(anchor, anchor + methods, 1))


def main():
    (RUNTIME / "src").mkdir(parents=True, exist_ok=True)
    for file in ["Cargo.lock", "Cargo.toml"]:
        shutil.copyfile(ROOT / "runtime" / file, RUNTIME / file)
    # Cargo checks mtimes. Reusing the original timestamps can accidentally
    # measure a previous probe's output as the unmodified baseline.
    shutil.copytree(ROOT / "runtime/src", RUNTIME / "src", dirs_exist_ok=True, copy_function=shutil.copyfile)
    orig = build("base")
    check = ROOT / "sdk/typescript/core/dist/turn_bg.wasm"
    base = (OUT / "base/turn_bg.wasm").read_bytes()
    assert base == check.read_bytes()
    for module in ["field.rs", "equation.rs"]:
        shutil.copyfile(Path("src") / module, RUNTIME / "src" / module)
    length = Path("src/length.rs").read_text()
    marker = '#[cfg(feature = "equation")]'
    assert length.count(marker) == 2
    target = RUNTIME / "src/length.rs"
    target.write_text(length.split(marker)[0])
    add(
        "lib.rs",
        "mod field;\nmod length;\n",
        """
        pub fn msp_field(key:&str,text:&str)->Option<String>{
            field::project(key,text)
        }
        pub fn msp_compare(value:&str,unit:&str,condition:&str)->Option<String>{
            length::compare(value,unit,condition)
        }
    """,
    )
    add(
        "python.rs",
        "",
        """
        #[staticmethod]
        #[pyo3(name = "msp_field")]
        fn py_msp_field(key:&str,text:&str)->Option<String>{
            Self::msp_field(key,text)
        }
        #[staticmethod]
        #[pyo3(name = "msp_compare")]
        fn py_msp_compare(value:&str,unit:&str,condition:&str)->Option<String>{
            Self::msp_compare(value,unit,condition)
        }
    """,
    )
    joined = build("fields")
    target.write_text(length.replace(marker, ""))
    add(
        "lib.rs",
        "",
        """
        pub fn msp_equation(text:&str,unit:&str)->Option<String>{
            length::equation(text,unit)
        }
    """,
    )
    add(
        "python.rs",
        "",
        """
        #[staticmethod]
        #[pyo3(name = "msp_equation")]
        fn py_msp_equation(text:&str,unit:&str)->Option<String>{
            Self::msp_equation(text,unit)
        }
    """,
    )
    equations = build("equations")
    run(
        "cargo",
        "build",
        "--locked",
        "--offline",
        "--release",
        "--features",
        "python",
        PYO3_PYTHON=str(ROOT / ".venv/bin/python"),
        PYO3_BUILD_EXTENSION_MODULE="1",
        **({"RUSTFLAGS": "-C link-arg=-undefined -C link-arg=dynamic_lookup"} if sys.platform == "darwin" else {}),
    )
    suffix = "dylib" if sys.platform == "darwin" else "so"
    shutil.copyfile(RUNTIME / f"target/release/libinside_turn.{suffix}", OUT / "_turn.so")
    print(
        json.dumps(
            {
                "baseline": orig,
                "matchesBuiltSDK": base == check.read_bytes(),
                "probe": joined,
                "increment": {k: joined[k] - v for k, v in orig.items()},
                "withEquations": equations,
                "equationIncrement": {k: equations[k] - v for k, v in orig.items()},
            },
            indent=2,
        )
    )


if __name__ == "__main__":
    main()
