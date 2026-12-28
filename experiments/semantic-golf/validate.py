"""Evaluate frozen variants with the original scorer. Keep raw sentences local."""

import csv
import sys
from score import suite, ud
from splits import paths, subset, fresh

split = sys.argv[1]
assert split in (
    "calibration",
    "blind",
    "test",
    "dev",
    "parallel",
    "transfer",
    "unseen",
)
if split in ("parallel", "transfer", "unseen"):
    data = dict(fresh(split))
elif split in ("blind", "calibration"):
    data = dict(subset(split))
else:
    data = {p.name: list(ud(p)) for p in paths(split)}
assert len(data) == {"dev": 14, "parallel": 15, "transfer": 14, "unseen": 11}.get(
    split, 17
)
if sys.argv[2:] == ["--confidence"] or (split == "unseen" and len(sys.argv) == 2):
    stages = [20, 21, 22, 23]
elif sys.argv[2:] == ["--followup"] or (
    split in ("parallel", "transfer") and len(sys.argv) == 2
):
    stages = [18, 19, 20]
elif len(sys.argv) > 2:
    stages = [tuple(sys.argv[2:])]
else:
    stages = [15, 17, 18]
results = suite(data, stages, True)
writer = csv.writer(sys.stdout, lineterminator="\n")
writer.writerow(
    "split stage language correct emitted gold precision recall f1 sentences covered exact node_correct node_emitted node_gold node_precision node_recall node_f1".split()
)
for stage, x in results.items():
    for lang, row in {"all": x["total"], **x["byLanguage"]}.items():
        writer.writerow([split, stage, lang, *row])
