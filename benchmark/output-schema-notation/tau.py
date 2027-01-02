"""Check compatibility of the optional local spec-only tau catalog."""

import csv
import json
import sys
from pathlib import Path

catalog = json.loads(Path(sys.argv[1]).read_text())
with open("results/tau-coverage.csv", "w", newline="") as file:
    writer = csv.writer(file, lineterminator="\n")
    writer.writerow(["cell", "tools", "string_or_error", "encoded_content"])
    for cell, tools in catalog.items():
        schemas = [tool["schema"] for tool in tools.values()]

        def envelope(s):
            branches = s.get("anyOf", [])
            return [x.get("type") for x in branches] == ["string", "object"] and "error" in branches[1].get(
                "properties", {}
            )

        writer.writerow(
            [cell, len(tools), sum(map(envelope, schemas)), sum("contentSchema" in s["anyOf"][0] for s in schemas)]
        )
