import csv
import gzip
import json
import subprocess
from functools import lru_cache

import tiktoken

enc = [tiktoken.get_encoding(n) for n in ["o200k_base", "cl100k_base"]]


@lru_cache(1024)
def measure(s):
    return len(s), len(s.encode()), *[len(e.encode_ordinary(s)) for e in enc]


names = ["depth", "width", "arrays", "optional", "nullable", "long", "words", "shared"]
with gzip.open("results/schema-token-cost.csv.gz", "wt", newline="") as f:
    w = csv.writer(f)
    w.writerow(names + ["arm", "chars", "bytes", "o200k", "cl100k", "per_leaf", "saved_full_pct", "over_A_pct"])
    with subprocess.Popen(["node", "grid.mjs"], stdout=subprocess.PIPE) as p:
        for line in p.stdout:
            args, *values = json.loads(line)
            stats = list(map(measure, values))
            for a, m in zip("ABCDEF", stats):
                n = m[2]
                w.writerow(
                    args
                    + [
                        a,
                        *m,
                        n / args[1],
                        round(100 * (1 - n / stats[-1][2]), 4),
                        round(100 * (n / stats[0][2] - 1), 4),
                    ]
                )
        assert p.wait() == 0
