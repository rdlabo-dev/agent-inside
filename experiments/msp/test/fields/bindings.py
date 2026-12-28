"""Check the same independent expectations in PyO3, then compare full results."""

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path("dist/link").resolve()))
from _turn import Turn


def load(name):
    return json.loads(Path(name).read_text())


def field(key, label):
    return json.loads(Turn.msp_field(key, label) or "null")


def compare(value, unit, condition):
    return json.loads(Turn.msp_compare(str(value), unit, condition) or "null")


def measure(case):
    s = field("length", case["source"] or "")
    unit = s["meaning"]["unit"] if s else ""
    results = [compare(v, unit, case["condition"]) for v in case["values"]]
    indices = None if None in results else [i for i, r in enumerate(results) if r["matches"]]
    assert indices == case["expected"], case
    out = {"name": case["case"], "result": indices}
    if results[0]:
        for key in ("operator", "threshold"):
            out[key] = results[0][key]
    return out


cases = [measure(c) for c in load("test/fields/lengths.json")]
objects = [
    field(k, v["description"])
    for row in load("dist/inputs.json") + load("dist/equation-inputs.json")
    for tool in row["visible"].values()
    for k, v in tool["properties"].items()
]
expected = load("dist/js.json")
checks = expected.pop("tests")
for text, unit, want in checks:
    assert Turn.msp_equation(text, unit) == want
assert {"cases": cases, "objects": objects} == expected
print(
    json.dumps({"lengthCases": len(cases), "fieldComparisons": len(objects), "equations": len(checks), "parity": True})
)
