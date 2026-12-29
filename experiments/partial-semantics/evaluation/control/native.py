"""Offline body measurements, not provider token accounting. Uses the pilot tokenizer."""

import json
import subprocess

import tiktoken

encoder = tiktoken.get_encoding("o200k_base")
report = {}
for line in subprocess.check_output(["node", "native.mjs"]).splitlines():
    row = json.loads(line)
    group = report.setdefault(row["panel"], {})
    totals = group.setdefault(row["arm"], {"requests": 0, "bytes": 0, "tokens": 0, "lost": 0})
    totals["requests"] += 1
    totals["bytes"] += len(row["body"].encode())
    totals["tokens"] += len(encoder.encode_ordinary(row["body"]))
    totals["lost"] += bool(row["lost"])
print(json.dumps(report, indent=2))
