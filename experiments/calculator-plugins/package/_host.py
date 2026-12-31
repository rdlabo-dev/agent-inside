from collections.abc import Callable
from dataclasses import dataclass
from types import ModuleType

from agent_inside import ReadFactsPlugin, ReadMeasurement

_Filter = Callable[[ModuleType, str], bool]


@dataclass(frozen=True)
class _Calculator:
    id: str
    accepts: _Filter | None

    def _engine(self, description: str) -> ModuleType | None:
        from . import _calculators

        if self.accepts and not self.accepts(_calculators, description):
            return None
        return _calculators

    def matches_field(self, question: str, field: str, description: str, /) -> bool:
        engine = self._engine(description)
        return engine is not None and engine.matches_field(self.id, question, field, description)

    def provide_read_facts(self, measurement: ReadMeasurement, /) -> tuple[str, ...] | None:
        engine = self._engine(measurement.description)
        if engine is None:
            return None
        result = engine.evaluate(
            [self.id], measurement.question, measurement.field, measurement.description, measurement.values
        )
        return tuple(result[1:]) if result else None


def calculator(plugin_id: str, accepts: _Filter | None = None) -> ReadFactsPlugin:
    return _Calculator(plugin_id, accepts)
