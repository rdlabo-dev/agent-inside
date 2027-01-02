from agent_inside import AgentPlugin

from ._runtime import ALL, calculator
from ._runtime._types import Dimension


def unit_conversion(*, dimensions: list[Dimension] | tuple[Dimension, ...] = ALL) -> AgentPlugin:
    """Add exact conversions to the next model request. Omit dimensions to enable all five."""
    return calculator("unit-conversion", dimensions)
