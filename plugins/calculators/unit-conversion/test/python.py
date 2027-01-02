import json
from pathlib import Path
from typing import assert_type
from unittest import TestCase

from agent_inside import AgentPlugin
from agent_inside_unit_conversion import unit_conversion
from tests.invoke import calculate

convert = assert_type(unit_conversion(dimensions=["mass"]), AgentPlugin)
assert convert.id == "unit-conversion"
reading = "mass", "Shipment mass (g)", ["1250"]
assert calculate(convert, "What is the shipment mass in kilograms?", *reading) == ["1.25kg"]
assert calculate(convert, "What is the net shipment mass in kilograms?", *reading) is None

cases = {row[0]: row[1:] for row in json.loads(Path("dist/panel.json").read_text())["cases"]}
assert calculate(convert, "Is the shipment mass under 2 kg?", *reading) is None

examples = {
    "length": "cable",
    "mass": "mass",
    "volume": "rate-reported",
    "duration": "minutes",
    "energy": "stored-energy",
}
for dimension in examples:
    selected = [dimension]
    plugin = unit_conversion(dimensions=selected)
    selected.clear()
    for other, key in examples.items():
        question, field, description, values, expected = cases[key]
        facts = calculate(plugin, question, field, description, values)
        assert facts == (expected[1:] if dimension == other else None)

for invalid in [[], ["mass", "mass"], ["weight"], "mass", None]:
    with TestCase().assertRaises(TypeError):
        unit_conversion(dimensions=invalid)
with TestCase().assertRaises(TypeError):
    unit_conversion(dimension="mass")
