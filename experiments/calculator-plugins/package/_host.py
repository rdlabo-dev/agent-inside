from collections.abc import Callable
from dataclasses import dataclass
from types import ModuleType

from agent_inside import ReadFactsPlugin, ReadMeasurement

_Filter = Callable[[ModuleType, str], bool]


@dataclass(frozen=True)
class _Calculator:
    id: str
    accepts: _Filter | None

    def provide_read_facts(self, measurement: ReadMeasurement, /) -> tuple[str, ...] | None:
        from . import _calculators

        if self.accepts and not self.accepts(_calculators, measurement.description):
            return None
        result = _calculators.evaluate(
            [self.id], measurement.question, measurement.field, measurement.description, measurement.values
        )
        return tuple(result[1:]) if result else None


def calculator(plugin_id: str, accepts: _Filter | None = None) -> ReadFactsPlugin:
    return _Calculator(plugin_id, accepts)
