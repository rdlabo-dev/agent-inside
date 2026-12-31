from agent_inside_zero_probe import zero_probe

probe = zero_probe()
question = "Is Balance (g) zero?"
assert probe.matches_field(question, "g", "Balance (g)") is True
assert probe.matches_field(question, "g", "Mass (g)") is False
