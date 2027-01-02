from unittest import TestCase

from agent_inside_measurement_comparison import measurement_comparison
from tests.invoke import calculate

plugin = measurement_comparison()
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
limited = measurement_comparison(dimensions=dimensions)
dimensions.pop()
assert calculate(limited, "1L以上？", "n", "容量（mL）", ["750"]) == ["n(L)>=1: false"]
assert calculate(limited, "1.5kg未満？", "n", "重量（g）", ["1250"]) == ["n(kg)<1.5: true"]
assert calculate(limited, "120cm以上？", "n", "全長（mm）", ["1200"]) is None
for invalid in [[], ["mass", "mass"], ["weight"], "mass", None]:
    with TestCase().assertRaises(TypeError):
        measurement_comparison(dimensions=invalid)
