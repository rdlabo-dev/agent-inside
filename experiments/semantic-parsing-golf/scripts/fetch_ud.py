#!/usr/bin/env python3
"""Fetch official UD v2.16 test splits into the experiment's local cache."""

import hashlib
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.request import urlopen

BENCHMARKS = Path(__file__).resolve().parents[1] / "benchmarks"
RELEASE, *TREEBANKS = (BENCHMARKS / "ud_treebanks.txt").read_text(encoding="utf-8").splitlines()
CACHE = BENCHMARKS / "ud" / RELEASE


def fetch(treebank):
    repo, stem, checksum = treebank.split()
    filename = f"{stem}-ud-test.conllu"
    path = CACHE / filename
    if not path.is_file() or hashlib.sha256(path.read_bytes()).hexdigest() != checksum:
        url = f"https://raw.githubusercontent.com/UniversalDependencies/UD_{repo}/{RELEASE}/{filename}"
        for attempt in range(3):
            try:
                with urlopen(url, timeout=45) as response:
                    body = response.read()
                if hashlib.sha256(body).hexdigest() != checksum:
                    raise ValueError(f"treebank checksum mismatch: {url}")
                temporary = path.with_suffix(".part")
                temporary.write_bytes(body)
                temporary.replace(path)
                break
            except (OSError, ValueError):
                if attempt == 2:
                    raise
    return f"{filename}: {path.stat().st_size:,} bytes"


if __name__ == "__main__":
    CACHE.mkdir(parents=True, exist_ok=True)
    with ThreadPoolExecutor(max_workers=8) as pool:
        for result in pool.map(fetch, TREEBANKS):
            print(result)
