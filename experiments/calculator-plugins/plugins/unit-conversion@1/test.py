import json
from pathlib import Path
from unittest import TestCase

from agent_inside import ReadMeasurement
from agent_inside_plugins import unit_conversion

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
        assert plugin.matches_field(question, field, description) == (dimension == other)
        assert plugin.provide_read_facts(reading) == (tuple(expected[1:]) if dimension == other else None)

for invalid in [[], ["mass", "mass"], ["weight"], "mass", None]:
    with TestCase().assertRaises(TypeError):
        unit_conversion(dimensions=invalid)
with TestCase().assertRaises(TypeError):
    unit_conversion(dimension="mass")
