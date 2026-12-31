from agent_inside import ReadFactsPlugin

from ._host import calculator


def zero_probe() -> ReadFactsPlugin:
    return calculator("zero-probe@1")
