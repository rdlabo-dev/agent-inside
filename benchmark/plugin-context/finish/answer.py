"""For the A–D experiment packages only."""

from agent_inside import AgentHooks, AgentPlugin, BeforeGenerateInput, BeforeGenerateOutput
from rules import packing_request, packing_text


def packing_answer(box: int | None) -> AgentPlugin:
    def before_generate(ctx: BeforeGenerateInput) -> BeforeGenerateOutput | None:
        target = packing_request(ctx.question, box)
        if not target:
            return None
        sku, size = target
        reads = ctx.get_reads()
        if len(reads) != 1 or reads[0].tool.name != "stock" or reads[0].args.get("sku") != sku:
            return None
        answer = packing_text(reads[0].result, size)
        return {"answer": answer} if answer else None

    return AgentPlugin("packing-answer", AgentHooks(before_generate=before_generate))
