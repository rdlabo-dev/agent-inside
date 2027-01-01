from agent_inside import AgentPlugin

from ._runtime import calculator


def zero_probe() -> AgentPlugin:
    return calculator("zero-probe")
