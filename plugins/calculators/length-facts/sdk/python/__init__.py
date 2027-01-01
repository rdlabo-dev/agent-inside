from agent_inside import AgentPlugin

from ._runtime import calculator


def length_facts() -> AgentPlugin:
    """Check a single length bound per reading, leaving selection and availability to the app."""
    return calculator("length-facts")
