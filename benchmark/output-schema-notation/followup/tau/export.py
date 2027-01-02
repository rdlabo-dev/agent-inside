"""Publish task-level measurements without conversations, local paths or identifiers."""

import csv
import json
import sys
from pathlib import Path

root = Path(sys.argv[1])


def write(name, values):
    with open("results/" + name + ".csv", "w", newline="") as file:
        writer = csv.DictWriter(file, fieldnames=list(values[0]), lineterminator="\n")
        writer.writeheader()
        writer.writerows(values)


rows = []
requests = []
for arm in ["None", "Current", "U2"]:
    folder = root / arm
    report = json.loads((folder / "submission.json").read_text())
    assert report["requested"]["complete"] and report["requested"]["scored_trials"] == 3
    for path in sorted(folder.glob("en-*/results.json")):
        data = json.loads(path.read_text())
        for r in data["simulations"]:
            messages = [m for m in r["messages"] if m["role"] == "assistant" and m.get("usage")]

            def usage(k):
                return sum(m["usage"][k] for m in messages)

            rows.append(
                dict(
                    arm=arm,
                    domain=path.parent.name,
                    trial=r["trial"],
                    reward=r["reward_info"]["reward"],
                    breakdown=json.dumps(r["reward_info"]["reward_breakdown"], sort_keys=True),
                    tools=" ".join(c["name"] for m in r["messages"] for c in m.get("tool_calls") or []),
                    duration=r["duration"],
                    termination=r["termination_reason"],
                    messages=len(messages),
                    input=usage("prompt_tokens"),
                    output=usage("completion_tokens"),
                    cached=usage("cached_tokens"),
                    total=usage("prompt_tokens") + usage("completion_tokens"),
                )
            )
    for line in (folder / "wire.jsonl").read_text().splitlines():
        r = json.loads(line)
        u = r["usage"] or {}
        requests.append(
            dict(
                arm=arm,
                at=r["at"],
                tools=r["count"],
                available_hints=r["shown"],
                http=r["status"],
                input=u.get("input_tokens"),
                output=u.get("output_tokens"),
                cached=u.get("input_tokens_details", {}).get("cached_tokens"),
                reasoning=u.get("output_tokens_details", {}).get("reasoning_tokens"),
            )
        )
assert len(rows) == 9
write("tau-trials", rows)
write("tau-usage", requests)
