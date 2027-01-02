"""Refresh offline inputs from the follow-up export and pinned tau2 checkout."""

import gzip
import json
import sys
from pathlib import Path

src, tau = map(Path, sys.argv[1:])
catalog = json.loads(src.read_text())
assert sum(map(len, catalog.values())) == 258
refs = {}
for d in ("airline", "retail", "telecom"):
    tasks = json.loads((tau / "data/tau2/domains" / d / "tasks.json").read_text())
    names = catalog["en-" + d]
    refs[d] = [
        [
            a["name"]
            for a in (t["evaluation_criteria"].get("actions") or [])
            if a.get("requestor") != "user" and a["name"] in names
        ]
        for t in tasks
    ]
for name, data in [("tau", catalog), ("references", refs)]:
    Path("fixtures/" + name + ".json.gz").write_bytes(
        gzip.compress(json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode(), mtime=0)
    )
