"""Deduplicate reconstructed sentences across all splits before judging."""

import hashlib
from pathlib import Path
from score import ud


def paths(split):
    manifest = "train.sha" if split == "train" else "inputs.sha"
    files = []
    for row in Path(manifest).read_text().splitlines():
        lang, digest, url = row.split()
        if f"-ud-{split}" in url:
            path = Path("target", split, lang)
            if hashlib.sha256(path.read_bytes()).hexdigest() != digest:
                raise ValueError(path)
            files.append(path)
    return sorted(files)


def subset(split):
    seen = set()
    for base in ("dev", "test"):
        for path in paths(base):
            seen.update(s for s, _ in ud(path))
    groups = {}
    for path in paths("train"):
        rows = []
        for text, gold in ud(path):
            if text in seen:
                continue
            seen.add(text)
            bucket = hashlib.sha256(text.encode()).digest()[0] % 4
            if split == ("blind" if bucket == 0 else "calibration"):
                rows.append((text, gold))
        groups.setdefault(path.name.split("-")[0], []).extend(rows)
    yield from groups.items()
