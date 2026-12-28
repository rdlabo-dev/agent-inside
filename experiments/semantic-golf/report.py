"""Flatten results for cross-implementation comparisons."""

import csv, json, sys
from pathlib import Path

writer = csv.writer(sys.stdout, lineterminator="\n")
writer.writerow(
    "split stage lang correct emitted gold precision recall f1 sentences covered exact node_correct node_emitted node_gold node_precision node_recall node_f1 macro_f1".split()
)
for split in ("dev", "test", "challenge"):
    for stage, x in json.loads(Path(f"target/{split}.json").read_text()).items():
        writer.writerow([split, stage, "all", *x["total"], x["macroF1"]])
        for lang, r in x["byLanguage"].items():
            writer.writerow([split, stage, lang, *r, None])
