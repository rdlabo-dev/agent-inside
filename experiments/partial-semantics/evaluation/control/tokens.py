"""Measure text payloads only. Run from this directory with tiktoken 0.12.0."""

import json
import subprocess

import tiktoken

encoder = tiktoken.get_encoding("o200k_base")
source = """
import {jobs,schema,challenge} from './study.mjs';
import {stock} from './stock.mjs';
import {recovery,denial} from './recovery.mjs';
console.log(JSON.stringify({jobs:[...jobs(),...recovery(),...challenge(),...stock(),...denial()],schemas:Array.from({length:8},(_,i)=>schema(i))}));
"""
data = json.loads(subprocess.check_output(["node", "--input-type=module", "-e", source]))
stats = {"schemas": [len(encoder.encode_ordinary(s)) for s in data["schemas"]]}
previous = {}
for trial in data["jobs"]:
    arm = trial["id"]
    current = encoder.encode_ordinary(trial["prompt"])
    if not current:
        continue
    last = previous.get(arm, [])
    shared = 0
    for a, b in zip(last, current):
        if a != b:
            break
        shared += 1
    stats.setdefault(arm, []).append([len(current), len(last), shared])
    previous[arm] = current
# Adjacent requests only, ideal exact prefix with no minimum size or rounding.
# Both arms have the same first request. Later requests keep or drop old rows.
stats["history"] = {}
for mode in ["append", "window"]:
    prior = []
    history = []
    rows = []
    for turn in range(8):
        history.append("".join(f"product {turn * 100 + i}: stock {i} units\n" for i in range(100)))
        prompt = "Read the most recent batch.\n" + "".join(history if mode == "append" else history[-2:])
        current = encoder.encode_ordinary(prompt)
        shared = 0
        for a, b in zip(prior, current):
            if a != b:
                break
            shared += 1
        rows.append([len(current), shared])
        prior = current
    stats["history"][mode] = rows
print(json.dumps(stats, indent=2))
