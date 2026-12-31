from typing import Literal, get_args

from agent_inside import ReadFactsPlugin

from ._host import calculator

_Dimension = Literal["length", "mass", "volume", "duration", "energy"]
_ALL = get_args(_Dimension)


def unit_conversion(*, dimensions: list[_Dimension] | tuple[_Dimension, ...] = _ALL) -> ReadFactsPlugin:
    """Convert a named quantity exactly for one reading or an explicit request for each. Omit dimensions to enable all five."""
    if dimensions is _ALL:
        return calculator("unit-conversion@1")
    if not isinstance(dimensions, (tuple, list)) or not dimensions:
        raise TypeError("Expected a nonempty list or tuple of dimensions")
    allowed = frozenset(dimensions)
    if len(allowed) != len(dimensions) or not allowed.issubset(_ALL):
        raise TypeError("Expected unique supported dimensions")
    return calculator("unit-conversion@1", lambda engine, description: engine.dimension(description) in allowed)
