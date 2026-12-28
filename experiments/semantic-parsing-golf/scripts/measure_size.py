#!/usr/bin/env python3
"""Build one isolated release Wasm and native executable per implementation."""

import argparse
import json
import os
import re
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "src"
TABLES = ["graph", "tiny", "micro", "small"]
VARIANTS = [*TABLES, "variants"]
SUPPORT = ["graph", "golf", "tiny", "micro", "small", "prose", "maximum", "variants", "benchmark_support"]
CANDIDATES = {
    "A": ("variants::variant_a", ["graph", "variants", "tiny"]),
    "B": ("variants::variant_b", ["graph", "variants", "tiny"]),
    "C": ("variants::variant_c", VARIANTS),
    "D": ("variants::variant_d", VARIANTS),
    "E": ("variants::variant_e", VARIANTS),
    "F": ("variants::variant_f", [*VARIANTS, "prose"]),
    "Golf": ("benchmark_support::golf_graph", ["golf"]),
    "Tiny": ("tiny::parse", ["graph", "tiny"]),
    "Micro": ("micro::parse", TABLES),
    "Small": ("small::parse", [*TABLES, "prose"]),
    "Maximum": ("maximum::parse", [*TABLES, "prose", "maximum"]),
    "NoIdentifiers": ("small::parse_mode::<false, true>", TABLES),
    "NoStructural": ("small::parse_mode::<true, false>", TABLES),
    "Proximity": ("benchmark_support::proximity", [*TABLES, "prose", "benchmark_support"]),
}
PROFILE = (ROOT / "Cargo.toml").read_text(encoding="utf-8").split("[profile.release]", 1)[1]
MANIFEST = (
    """[package]
name = "spg-probe"
edition = "2024"
version = "0.0.0"
publish = false

[lib]
crate-type = ["cdylib", "rlib"]

[profile.release]"""
    + PROFILE
)
SOURCE_LITERAL = re.compile(r'"([^"\\\n]+)"')


def gzip_size(data):
    result = subprocess.run(["gzip", "-9", "-n", "-c"], input=data, capture_output=True, check=True)
    return len(result.stdout)


def run(args, cwd, env=None):
    proc = subprocess.run(args, cwd=cwd, env=env, text=True, capture_output=True)
    if proc.returncode != 0:
        raise RuntimeError(f"{' '.join(args)} failed:\n{proc.stdout}{proc.stderr}")
    return proc


def uleb(data, offset):
    value = 0
    shift = 0
    while True:
        byte = data[offset]
        offset += 1
        value |= (byte & 0x7F) << shift
        if byte < 0x80:
            return value, offset
        shift += 7


def data_segments(wasm):
    offset = 8
    while offset < len(wasm):
        section = wasm[offset]
        size, start = uleb(wasm, offset + 1)
        offset = start + size
        if section != 11:
            continue
        count, cursor = uleb(wasm, start)
        for _ in range(count):
            flags, cursor = uleb(wasm, cursor)
            if flags == 2:
                _, cursor = uleb(wasm, cursor)
            if flags in (0, 2):
                if wasm[cursor] != 0x41:
                    raise ValueError("expected linker active data segment i32.const")
                _, cursor = uleb(wasm, cursor + 1)
                if wasm[cursor] != 0x0B:
                    raise ValueError("expected data segment offset end")
                cursor += 1
            elif flags != 1:
                raise ValueError(f"unsupported data segment flags: {flags}")
            length, cursor = uleb(wasm, cursor)
            yield wasm[cursor : cursor + length]
            cursor += length


def embedded_dictionary(wasm, sources):
    """Union of byte ranges of named cue strings resident in Wasm data segments."""
    needles = {
        item.encode()
        for source in sources
        if source.name in {"tiny.rs", "small.rs", "micro.rs", "prose.rs", "maximum.rs", "golf.rs"}
        for item in SOURCE_LITERAL.findall(source.read_text(encoding="utf-8"))
        if any(c.isalpha() for c in item)
    }
    out = bytearray()
    for segment in data_segments(wasm):
        hits = []
        for needle in needles:
            start = segment.find(needle)
            while start >= 0:
                hits.append((start, start + len(needle)))
                start = segment.find(needle, start + 1)
        end = 0
        for start, stop in sorted(hits):
            if end < stop:
                out.extend(segment[max(end, start) : stop])
                end = stop
    return bytes(out)


def write_probe(project, parser):
    project.mkdir()
    source = project / "src"
    source.mkdir()
    (project / "Cargo.toml").write_text(MANIFEST, encoding="utf-8")
    modules = "\n".join(f"#[path = {json.dumps(str(SRC / (module + '.rs')))}] mod {module};" for module in SUPPORT)
    (source / "lib.rs").write_text(
        f"""
#![allow(dead_code)]
{modules}
pub use graph::ParseResult;
#[cfg(target_arch = "wasm32")]
#[path = {json.dumps(str(SRC / "wasm.rs"))}]
mod wasm;
pub fn parse(input: &str) -> ParseResult<'_> {{ {parser}(input) }}
""",
        encoding="utf-8",
    )
    body = "black_box(spg_probe::parse(black_box(&input)));" if parser else "black_box(&input);"
    if not parser:
        (source / "lib.rs").write_text("", encoding="utf-8")
    (source / "main.rs").write_text(
        f"""
use std::hint::black_box;
fn main() {{
    let input = std::env::args().nth(1).unwrap_or_default();
    for _ in 0..128 {{ {body} }}
}}
""",
        encoding="utf-8",
    )


def build(probe, wasm):
    env = {**os.environ, "CARGO_TARGET_DIR": str(probe / "target")}
    native_args = ["cargo", "build", "--release", "--bin", "spg-probe", "--offline"]
    run(native_args, probe, env)
    if wasm:
        run(["cargo", "build", "--release", "--lib", "--target", "wasm32-unknown-unknown", "--offline"], probe, env)
    return probe / "target"


def measure(work, baseline, name, parser, modules):
    probe = work / name
    write_probe(probe, parser)
    target = build(probe, True)
    native = target / "release" / "spg-probe"
    wasm = (target / "wasm32-unknown-unknown" / "release" / "spg_probe.wasm").read_bytes()
    docs = ("17匹のカエル | 9 cm | ١٧ ضفادع | Price per person. " * 8)[:256]
    time = run(["/usr/bin/time", "-f", "%M", str(native), docs], probe)
    sources = [SRC / f"{module}.rs" for module in modules]
    embedded = embedded_dictionary(wasm, sources)
    return {
        "source_files": [str(path.relative_to(ROOT)) for path in sources],
        "source_raw": sum(path.stat().st_size for path in sources),
        "source_gzip": sum(gzip_size(path.read_bytes()) for path in sources),
        "dictionary_raw": len(embedded),
        "dictionary_gzip": gzip_size(embedded) if embedded else 0,
        "wasm_raw": len(wasm),
        "wasm_gzip": gzip_size(wasm),
        "native_raw": native.stat().st_size,
        "native_increment": native.stat().st_size - baseline,
        "native_peak_kb": int(time.stderr.strip()),
    }


def main():
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument("--dev-only", action="store_true", help="merge into dev-results.json, never eval results")
    options = args.parse_args()
    build_root = ROOT / "target"
    build_root.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="size-probes-", dir=build_root) as temp:
        work = Path(temp)
        empty = work / "empty"
        write_probe(empty, None)
        baseline = (build(empty, False) / "release" / "spg-probe").stat().st_size
        print(
            f"Runtime dependencies: std / core only (0 external crates); empty native baseline: {baseline} bytes",
            flush=True,
        )
        print(
            f"{'Candidate':<16} {'Src B':>8} {'Src gz':>8} {'Rule B':>8} {'Rule gz':>8} {'Wasm B':>8} {'Wasm gz':>8} {'Native +B':>10} {'Peak KB':>8}",
            flush=True,
        )
        values = {}
        for name, (parser, modules) in CANDIDATES.items():
            row = measure(work, baseline, name, parser, modules)
            values[name] = row
            print(
                f"{name:<16} {row['source_raw']:>8} {row['source_gzip']:>8} {row['dictionary_raw']:>8} "
                f"{row['dictionary_gzip']:>8} {row['wasm_raw']:>8} {row['wasm_gzip']:>8} "
                f"{row['native_increment']:>10} {row['native_peak_kb']:>8}",
                flush=True,
            )
    data = {"empty_native_raw": baseline, "external_crates": 0, "runtime": ["std", "core"], "by_candidate": values}
    directory = ROOT / "benchmarks"
    (directory / "sizes.json").write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")
    results = directory / ("dev-results.json" if options.dev_only else "results.json")
    if results.exists():
        report = json.loads(results.read_text(encoding="utf-8"))
        report["sizes"] = data
        results.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    try:
        main()
    except (RuntimeError, OSError, ValueError) as error:
        sys.exit(str(error))
