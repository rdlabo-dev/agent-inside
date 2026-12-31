import json
from pathlib import Path
from typing import assert_type
from unittest import TestCase

from agent_inside import ReadMeasurement
from agent_inside_unit_conversion import unit_conversion

convert = unit_conversion(dimensions=["mass"])
assert convert.id == "unit-conversion"
reading = ReadMeasurement("What is the shipment mass in kilograms?", "mass", "Shipment mass (g)", ("1250",))
facts = assert_type(convert.provide_read_facts(reading), tuple[str, ...] | None)
assert facts == ("1.25kg",)
net = ReadMeasurement("What is the net shipment mass in kilograms?", "mass", "Shipment mass (g)", ("1250",))
assert convert.provide_read_facts(net) is None

cases = {row[0]: row[1:] for row in json.loads(Path("dist/panel.json").read_text())["cases"]}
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
        reading = ReadMeasurement(question, field, description, tuple(values))
        matches = assert_type(plugin.matches_field(question, field, description), bool)
        assert matches == (dimension == other)
        assert plugin.provide_read_facts(reading) == (tuple(expected[1:]) if dimension == other else None)

for invalid in [[], ["mass", "mass"], ["weight"], "mass", None]:
    with TestCase().assertRaises(TypeError):
        unit_conversion(dimensions=invalid)
with TestCase().assertRaises(TypeError):
    unit_conversion(dimension="mass")
