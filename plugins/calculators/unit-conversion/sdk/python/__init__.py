from typing import get_args

from agent_inside import AgentPlugin

from ._runtime import calculator
from ._types import Dimension

_ALL = get_args(Dimension.__value__)


def unit_conversion(*, dimensions: list[Dimension] | tuple[Dimension, ...] = _ALL) -> AgentPlugin:
    """Convert a named quantity exactly for one reading or an explicit request for each. Omit dimensions to enable all five."""
    if dimensions is _ALL:
        return calculator("unit-conversion")
    if not isinstance(dimensions, (tuple, list)) or not dimensions:
        raise TypeError("Expected a nonempty list or tuple of dimensions")
    allowed = frozenset(dimensions)
    if len(allowed) != len(dimensions) or not allowed.issubset(_ALL):
        raise TypeError("Expected unique supported dimensions")
    return calculator("unit-conversion", tuple(dimensions))
