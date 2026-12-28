"""Evaluate frozen variants with the original scorer. Keep raw sentences local."""

import csv
import sys
from score import suite, ud
from splits import paths, subset, fresh

split = sys.argv[1]
assert split in ("calibration", "blind", "test", "dev", "parallel", "transfer")
if split in ("parallel", "transfer"):
    data = dict(fresh(split))
elif split in ("blind", "calibration"):
    data = dict(subset(split))
else:
    data = {p.name: list(ud(p)) for p in paths(split)}
assert len(data) == {"dev": 14, "parallel": 15, "transfer": 14}.get(split, 17)
stages = (
    [18, 19, 20]
    if sys.argv[2:] == ["--followup"] or split in ("parallel", "transfer")
    else [15, 17, 18]
)
results = suite(
    data,
    (
        [tuple(sys.argv[2:])]
        if len(sys.argv) > 2 and sys.argv[2] != "--followup"
        else stages
    ),
    True,
)
writer = csv.writer(sys.stdout, lineterminator="\n")
writer.writerow(
    "split stage language correct emitted gold precision recall f1 sentences covered exact node_correct node_emitted node_gold node_precision node_recall node_f1".split()
)
for stage, x in results.items():
    for lang, row in {"all": x["total"], **x["byLanguage"]}.items():
        writer.writerow([split, stage, lang, *row])
