from agent_inside import AgentPlugin

from ._runtime import calculator


def length_comparison() -> AgentPlugin:
    """Annotate each reading with a length comparison. The app decides which items qualify."""
    return calculator("length-comparison")
