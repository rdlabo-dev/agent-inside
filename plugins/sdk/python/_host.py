from types import ModuleType

from agent_inside import ReadMeasurement

from ._types import _Filter, _Settings


class Calculator(_Settings):
    __slots__ = ()

    def _engine(self, description: str) -> ModuleType | None:
        from . import _calculators

        if self.accepts and not self.accepts(_calculators, description):
            return None
        return _calculators

    def matches_field(self, question: str, field: str, description: str, /) -> bool:
        engine = self._engine(description)
        return engine is not None and engine.matches_field(question, field, description)

    def provide_read_facts(self, measurement: ReadMeasurement, /) -> tuple[str, ...] | None:
        engine = self._engine(measurement.description)
        if engine is None:
            return None
        result = engine.evaluate(measurement.question, measurement.field, measurement.description, measurement.values)
        return tuple(result) if result is not None else None


def calculator(plugin_id: str, accepts: _Filter | None = None) -> Calculator:
    return Calculator(plugin_id, accepts)
