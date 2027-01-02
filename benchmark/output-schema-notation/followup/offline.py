import json
from pathlib import Path

import tiktoken
from stats import write

e = tiktoken.get_encoding("o200k_base")
p = Path("results/offline.json")
write(
    "hint-cost",
    [
        dict(
            stage=s,
            id=i,
            tokens=sum(len(e.encode_ordinary(x)) for x in hints),
            bytes=sum(len(x.encode()) for x in hints),
        )
        for s, i, hints in json.loads(p.read_text())
    ],
)
p.unlink()
