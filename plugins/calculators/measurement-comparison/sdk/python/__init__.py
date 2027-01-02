from agent_inside import AgentPlugin

from ._runtime import ALL, calculator
from ._runtime._types import Dimension


def measurement_comparison(*, dimensions: list[Dimension] | tuple[Dimension, ...] = ALL) -> AgentPlugin:
    """Compare each measurement against a single bound. Omit dimensions to enable all five."""
    return calculator("measurement-comparison", dimensions)
