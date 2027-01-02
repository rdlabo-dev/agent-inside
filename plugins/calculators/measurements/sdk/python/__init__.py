from agent_inside import AgentPlugin

from ._runtime import ALL, calculator
from ._runtime._types import Dimension


def measurements(*, dimensions: list[Dimension] | tuple[Dimension, ...] = ALL) -> AgentPlugin:
    """Convert measurements or compare them with one limit. Defaults to all five dimensions."""
    return calculator("measurements", dimensions)
