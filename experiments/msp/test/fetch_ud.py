"""Optional evaluation data only. Run from experiments/msp with Homebrew gh."""

import hashlib
import subprocess
import sys
from pathlib import Path

group = "blind" if "--blind" in sys.argv else "ud"
ROOT = Path("dist") / group
SOURCES = Path(f"test/{group}-sources.tsv")
HASHES = Path(f"test/{group}-sha256.txt")


def download(repo, name):
    cmd = [
        "gh",
        "api",
        f"repos/UniversalDependencies/UD_{repo}/contents/{name}?ref=r2.19",
        "-H",
        "Accept: application/vnd.github.raw+json",
    ]
    for _ in range(2):
        try:
            return subprocess.check_output(cmd, timeout=60)
        except subprocess.TimeoutExpired:
            print(f"Timeout reading {name}, retrying", file=sys.stderr)
    return subprocess.check_output(cmd, timeout=120)


def fetch(row, hashes):
    lang, repo, license_id = row.split("\t")
    suffix = "txt" if lang == "fi" else "md"
    readme = ROOT / f"{lang}.md"
    notice = readme.read_bytes() if readme.exists() else download(repo, f"README.{suffix}")
    if f"License: {license_id}" not in notice.decode():
        raise ValueError(f"{repo} license mismatch")
    (ROOT / f"{lang}.md").write_bytes(notice)
    name = f"{lang}_{repo.split('-')[1].lower()}-ud-test.conllu"
    path = ROOT / name
    data = path.read_bytes() if path.exists() else download(repo, name)
    digest = hashlib.sha256(data).hexdigest()
    if hashes and hashes.get(name) != digest:
        raise ValueError(f"{name} hash mismatch")
    print(lang, license_id, len(data), flush=True)
    path.write_bytes(data)
    return f"{digest}  {name}\n"


if __name__ == "__main__":
    ROOT.mkdir(parents=True, exist_ok=True)
    known = {v: k for k, v in (line.split() for line in HASHES.read_text().splitlines())} if HASHES.exists() else {}
    records = [fetch(row, known) for row in SOURCES.read_text().splitlines()]
    if not known:
        HASHES.write_text("".join(records))
