"""Post-hoc check: how often does a unit span coincide with the UD head?"""

from pathlib import Path
from score import infer, ud

print("lang,unit_edges,ud_head_matches")
for p in sorted(Path("target/test").iterdir()):
    rows = list(ud(p))
    n = hits = 0
    for (_, gold), edges in zip(rows, infer(15, [s for s, _ in rows])):
        for k, a, b, c, d in edges:
            if k == "unit":
                n += 1
                hits += ("quantity", c, d, a, b) in gold
    print(p.name, n, hits, sep=",")
