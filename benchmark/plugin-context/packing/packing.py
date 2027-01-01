from collections.abc import Callable

from agent_inside import AgentHooks, AgentPlugin, BeforeGenerateInput, BeforeGenerateOutput
from rules import packing_text


def packing_note(select: Callable[[str], tuple[str, int] | None]) -> AgentPlugin:
    def before_generate(ctx: BeforeGenerateInput) -> BeforeGenerateOutput | None:
        request = select(ctx.question)
        if not request:
            return None
        sku, size = request
        matches = [
            (index, read.result)
            for index, read in enumerate(ctx.get_reads())
            if read.tool.name == "stock" and read.args.get("sku") == sku
        ]
        if len(matches) != 1:
            return None
        index, result = matches[0]
        text = packing_text(result, size)
        return {"notes": [{"read_index": index, "text": text}]} if text else None

    return AgentPlugin(id="packing-note", hooks=AgentHooks(before_generate=before_generate))
