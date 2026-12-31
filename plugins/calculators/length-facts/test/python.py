from agent_inside import ReadMeasurement
from agent_inside_length_facts import length_facts

plugin = length_facts()


def facts(question: str) -> tuple[str, ...] | None:
    return plugin.provide_read_facts(
        ReadMeasurement(question, "length", "Total length of the rope in millimeters.", ("120", "1200"))
    )


assert facts("at least 120 cm") == ("length(cm)>=120: false", "length(cm)>=120: true")
assert facts("Is the combined length at least 120 cm?") is None

question = "Is the usable length of the rope over 120 cm?"
description = "Usable length of the rope (cm)"
assert not plugin.matches_field(question, "total", "Total length of the rope in millimeters.")
assert plugin.matches_field(question, "usable", description)
assert not plugin.matches_field(question, "price", "Price (USD)")
assert facts(question) is None
inclusive = ReadMeasurement("Is the usable length of the rope at least 120 cm?", "usable", description, ("120",))
assert plugin.provide_read_facts(inclusive) == ("usable(cm)>=120: true",)
assert plugin.provide_read_facts(ReadMeasurement(question, "usable", description, ("120",))) == (
    "usable(cm)>120: false",
)
