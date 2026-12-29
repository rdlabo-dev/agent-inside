"""Verify the frozen English sample against a local τ² release."""

import hashlib
import json
import sys
from pathlib import Path

MANIFEST_SHA256 = "a0e372ec30b8b38b98b0345e861e9759f86d3c85fe12a0c0261af706582dccb5"


def verified(path, expected):
    data = path.read_bytes()
    if hashlib.sha256(data).hexdigest() != expected:
        raise ValueError(f"SHA-256 mismatch for {path.name}")
    return data


def select(root):
    manifest = Path(__file__).with_name("manifest.json")
    lock = json.loads(verified(manifest, MANIFEST_SHA256))
    data = root / "data/tau2"
    frame = json.loads(verified(data / "benchmarks/text.json", lock["frame_sha256"]))
    english = {c["domain"]: c["binding_revision"] for c in frame["cells"] if c["language"] == "en"}
    if english.keys() != lock["cells"].keys():
        raise ValueError("English domain set changed")

    src = root / "src/tau2"
    files = {"config.py", "runner/presets.py", "metrics/benchmark.py"}
    files.update(f"evaluator/{p.name}" for p in (src / "evaluator").glob("*.py"))
    if files != lock["source_sha256"].keys():
        raise ValueError("Evaluator file set changed")
    for name in sorted(files):
        verified(src / name, lock["source_sha256"][name])

    cells = {}
    for domain, binding in english.items():
        subset = frame["task_subsets"][domain]
        path = data / "task_subsets" / (subset["name"] + ".json")
        ids = json.loads(verified(path, subset["sha256"]))["task_ids"]
        if len(ids) != 50 or not all(isinstance(t, str) for t in ids) or len(set(ids)) != 50:
            raise ValueError(f"Expected 50 unique canonical IDs for {domain}")

        prefix = f"{lock['namespace']}\n{domain}\n"
        ranked = sorted((hashlib.sha256((prefix + t).encode("utf-8")).digest(), t) for t in ids)
        chosen = {t for _, t in ranked[:10]}
        positions = [i for i, t in enumerate(ids, 1) if t in chosen]
        cells[domain] = {
            **subset,
            "binding_revision": binding,
            "released_count": len(ids),
            "selected_count": len(chosen),
            "one_based_positions": positions,
            "canonical_task_ids": [ids[i - 1] for i in positions],
        }
    if cells != lock["cells"]:
        raise ValueError("Reconstructed selection differs from the frozen sample")
    return cells


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("Usage: python3 sample.py TAU2_ROOT")
    try:
        sample = select(Path(sys.argv[1]))
    except (OSError, ValueError, KeyError) as error:
        sys.exit(str(error))
    for domain, cell in sample.items():
        count = f"{cell['selected_count']}/{cell['released_count']}"
        print(domain, count, cell["one_based_positions"])
