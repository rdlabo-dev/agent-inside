"""Obtain text only from the original release. No language is given to a parser."""

import hashlib
import json
import re
import tarfile
from pathlib import Path

source = Path("dist/flores200_dataset.tar.gz")
digest = "b8b0b76783024b85797e5cc75064eb83fc5288b41e9654dabc7be6ae944011f6"
names = dict(
    zip(
        "en fr de es ja zh ko th vi ar he hi bn tr fi".split(),
        "eng_Latn fra_Latn deu_Latn spa_Latn jpn_Jpan zho_Hans kor_Hang tha_Thai vie_Latn arb_Arab heb_Hebr hin_Deva ben_Beng tur_Latn fin_Latn".split(),
        strict=True,
    )
)
assert hashlib.sha256(source.read_bytes()).hexdigest() == digest
with tarfile.open(source) as archive:
    for split in ("dev", "devtest"):
        corpus = {
            lang: archive.extractfile(f"./flores200_dataset/{split}/{code}.{split}").read().decode("utf-8").splitlines()
            for lang, code in names.items()
        }
        count = 997 if split == "dev" else 1012
        assert all(len(items) == count for items in corpus.values())
        Path(f"dist/{split}.json").write_text(json.dumps(corpus, ensure_ascii=False))
        ids = sorted(
            (i for i, x in enumerate(corpus["en"]) if re.search(r"\d", x)),
            key=lambda i: hashlib.sha256(f"msp-golf-v1|{split}|{i + 1}".encode()).hexdigest(),
        )
        selected = ids[:30]
        Path(f"dist/{split}-ids.json").write_text(json.dumps(selected))
        print(split, len(ids), [i + 1 for i in selected])
