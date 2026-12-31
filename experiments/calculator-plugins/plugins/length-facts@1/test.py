from agent_inside import ReadMeasurement
from agent_inside_plugins import length_facts

plugin = length_facts()


def facts(question):
    return plugin.provide_read_facts(
        ReadMeasurement(question, "length", "Total length of the rope in millimeters.", ("120", "1200"))
    )


assert facts("at least 120 cm") == ("length(cm)>=120: false", "length(cm)>=120: true")
assert facts("Is the combined length at least 120 cm?") is None
