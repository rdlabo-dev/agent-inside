"""Download evaluation inputs only. Preserve upstream terms; never commit text."""

from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import hashlib, subprocess, sys

sources = """en English-EWT
ja Japanese-GSD
zh Chinese-GSD
ko Korean-GSD
fr French-GSD
de German-GSD
es Spanish-AnCora
pt Portuguese-Bosque
ar Arabic-PADT
hi Hindi-HDTB
th Thai-PUD
vi Vietnamese-VTB
tr Turkish-IMST
fi Finnish-TDT
ru Russian-SynTagRus
id Indonesian-GSD
sv Swedish-Talbanken"""


def fetch(row):
    lang, repo = row.split()
    split = sys.argv[1]
    if split == "dev" and lang in ("th", "id", "sv"):
        return
    file = f'{lang}_{repo.split("-")[1].lower()}-ud-{split}.conllu'
    url = f"https://raw.githubusercontent.com/UniversalDependencies/UD_{repo}/r2.18/{file}"
    dest = Path("target") / split / lang
    dest.parent.mkdir(parents=True, exist_ok=True)
    if not dest.exists():
        tmp = dest.with_suffix(".tmp")
        subprocess.run(["curl", "--retry", "2", "-fsSL", url, "-o", tmp], check=True)
        tmp.replace(dest)
    print(lang, hashlib.sha256(dest.read_bytes()).hexdigest(), url, flush=True)


if __name__ == "__main__":
    with ThreadPoolExecutor(5) as pool:
        list(pool.map(fetch, sources.splitlines()))
