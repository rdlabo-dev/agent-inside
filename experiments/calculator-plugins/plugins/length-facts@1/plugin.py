from agent_inside import ReadFactsPlugin

from ._host import calculator


def length_facts() -> ReadFactsPlugin:
    """Check one length bound per public reading. Does not combine or select items."""
    return calculator("length-facts@1")
