from agent_inside_zero_probe import zero_probe
from tests.invoke import calculate

probe = zero_probe()
question = "Is Balance (g) zero?"
assert calculate(probe, question, "g", "Balance (g)", ["0", "1"]) == ["g=0: true", "g=0: false"]
assert calculate(probe, question, "g", "Mass (g)", ["0"]) is None
