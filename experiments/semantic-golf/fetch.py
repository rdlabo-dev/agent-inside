"""Only evaluation needs network. Read the terms in each upstream treebank."""

from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import hashlib, subprocess, sys


def fetch(entry):
    lang, digest, url = entry.split()
    split = sys.argv[1]
    if f"-ud-{split}" not in url:
        return
    path = Path("target", split, lang)
    path.parent.mkdir(parents=True, exist_ok=True)
    if not path.exists():
        tmp = path.with_suffix(".tmp")
        subprocess.run(["curl", "--retry", "2", "-fsSL", url, "-o", tmp], check=True)
        tmp.replace(path)
    if hashlib.sha256(path.read_bytes()).hexdigest() != digest:
        raise ValueError(path)


if __name__ == "__main__":
    with ThreadPoolExecutor(5) as pool:
        list(
            pool.map(
                fetch,
                Path("train.sha" if sys.argv[1] == "train" else "inputs.sha")
                .read_text()
                .splitlines(),
            )
        )
