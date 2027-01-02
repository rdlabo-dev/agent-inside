import json
from typing import get_args

from agent_inside import AgentHooks, AgentPlugin, BeforeGenerateInput, BeforeGenerateOutput, PluginNote

from ._types import Dimension

ALL = get_args(Dimension.__value__)


def calculator(plugin_id: str, dimensions: list[Dimension] | tuple[Dimension, ...] = ALL) -> AgentPlugin:
    selected = None
    if dimensions is not ALL:
        if not isinstance(dimensions, (tuple, list)) or not dimensions:
            raise TypeError("Expected a nonempty list or tuple of dimensions")
        allowed = frozenset(dimensions)
        if len(allowed) != len(dimensions) or not allowed.issubset(ALL):
            raise TypeError("Expected unique supported dimensions")
        selected = tuple(dimensions)

    def before_generate(ctx: BeforeGenerateInput) -> BeforeGenerateOutput | None:
        if not ctx.step:
            return None
        from . import _calculators

        if not _calculators.applicable(ctx.question):
            return None

        reads = [[r.tool.name, r.tool.output_schema, r.result] for r in ctx.get_reads()]
        if not reads:
            return None
        notes: list[PluginNote] = []

        def add(index: int, field: str, description: str, array: str | None, is_list: bool, facts: list[str]) -> None:
            calculation: dict[str, str | list[str]] = {"plugin": plugin_id, "field": field, "description": description}
            if array is not None:
                calculation["array"] = array
            if is_list:
                calculation["facts"] = facts
            else:
                calculation["fact"] = facts[0]
            text = json.dumps({"calculation": calculation}, ensure_ascii=False, separators=(",", ":"), sort_keys=True)
            notes.append({"read_index": index, "text": text})

        _calculators.annotate(ctx.question, reads, add, selected)
        return {"notes": notes} if notes else None

    return AgentPlugin(id=plugin_id, hooks=AgentHooks(before_generate=before_generate))
