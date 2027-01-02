import json
from pathlib import Path
from typing import assert_type
from unittest import TestCase

from agent_inside import AgentPlugin
from agent_inside_measurements import measurements
from tests.invoke import calculate

convert = assert_type(measurements(dimensions=["mass"]), AgentPlugin)
assert convert.id == "measurements"
reading = "mass", "Shipment mass (g)", ["1250"]
assert calculate(convert, "What is the shipment mass in kilograms?", *reading) == ["1.25kg"]
assert calculate(convert, "What is the net shipment mass in kilograms?", *reading) is None

cases = {row[0]: row[1:] for row in json.loads(Path("dist/panel.json").read_text())["cases"]}
assert calculate(convert, "Is the shipment mass under 2 kg?", *reading) == ["mass(kg)<2: true"]

examples = {
    "length": "cable",
    "mass": "mass",
    "volume": "rate-reported",
    "duration": "minutes",
    "energy": "stored-energy",
}
for dimension in examples:
    selected = [dimension]
    plugin = measurements(dimensions=selected)
    selected.clear()
    for other, key in examples.items():
        question, field, description, values, expected = cases[key]
        facts = calculate(plugin, question, field, description, values)
        assert facts == (expected[1:] if dimension == other else None)

for invalid in [[], ["mass", "mass"], ["weight"], "mass", None]:
    with TestCase().assertRaises(TypeError):
        measurements(dimensions=invalid)
with TestCase().assertRaises(TypeError):
    measurements(dimension="mass")

plugin = measurements()
total = "Total length of the rope in millimeters."


def facts(question: str) -> list[str] | None:
    return calculate(plugin, question, "length", total, ["120", "1200"])


assert facts("at least 120 cm") == ["length(cm)>=120: false", "length(cm)>=120: true"]
assert facts("Is the combined length at least 120 cm?") is None

question = "Is the usable length of the rope over 120 cm?"
usable = "Usable length of the rope (cm)"
assert calculate(plugin, question, "total", total, ["120"]) is None
assert calculate(plugin, question, "price", "Price (USD)", ["120"]) is None
assert facts(question) is None
inclusive = "Is the usable length of the rope at least 120 cm?"
assert calculate(plugin, inclusive, "usable", usable, ["120"]) == ["usable(cm)>=120: true"]
assert calculate(plugin, question, "usable", usable, ["120"]) == ["usable(cm)>120: false"]

dimensions = ["mass", "volume"]
limited = measurements(dimensions=dimensions)
dimensions.pop()
assert calculate(limited, "1L以上？", "n", "容量（mL）", ["750"]) == ["n(L)>=1: false"]
assert calculate(limited, "1.5kg未満？", "n", "重量（g）", ["1250"]) == ["n(kg)<1.5: true"]
assert calculate(limited, "120cm以上？", "n", "全長（mm）", ["1200"]) is None
