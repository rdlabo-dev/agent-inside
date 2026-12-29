"""Run with tiktoken 0.12.0 from the experiment directory."""

import json
import subprocess

import tiktoken

encoder = tiktoken.get_encoding("o200k_base")
labels = subprocess.check_output(["node", "r-cases.mjs", "labels"], text=True).splitlines()
counts = {s: len(encoder.encode_ordinary(s)) for s in labels}
with open("r-cases-tokens.json", "w", encoding="utf-8") as output:
    json.dump(counts, output, ensure_ascii=False, indent=2, sort_keys=True)
    output.write("\n")
