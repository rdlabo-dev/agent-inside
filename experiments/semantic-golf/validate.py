"""Evaluate frozen variants with the original scorer. Keep raw sentences local."""

import csv
import sys
from score import suite, ud
from splits import paths, subset

split = sys.argv[1]
assert split in ("calibration", "blind", "test", "dev")
if split in ("blind", "calibration"):
    data = dict(subset(split))
else:
    data = {p.name: list(ud(p)) for p in paths(split)}
assert len(data) == (14 if split == "dev" else 17)
results = suite(
    data, [tuple(sys.argv[2:])] if len(sys.argv) > 2 else [15, 17, 18], True
)
writer = csv.writer(sys.stdout, lineterminator="\n")
writer.writerow(
    "split stage language correct emitted gold precision recall f1 sentences covered exact node_correct node_emitted node_gold node_precision node_recall node_f1".split()
)
for stage, x in results.items():
    for lang, row in {"all": x["total"], **x["byLanguage"]}.items():
        writer.writerow([split, stage, lang, *row])
