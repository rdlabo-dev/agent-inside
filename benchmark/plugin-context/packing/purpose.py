from typing import Literal

from agent_inside import AgentHooks, AgentPlugin, BeforeGenerateInput, BeforeGenerateOutput
from rules import confirmed_bottles

Screen = Literal["stocktake", "dispatch"] | None


def describe_boxes(question: str, bottles: int, screen: Screen) -> str | None:
    """The app ships loose bottles in an additional box."""
    if question == "Aの満箱は何箱？":
        screen = "stocktake"
    elif question == "Aを全量送るには何箱必要？":
        screen = "dispatch"
    elif question != "Aは何箱になる？":
        return None

    full, rest = divmod(bottles, 12)
    if screen == "stocktake":
        return f"満箱は{full}箱、残り{rest}本"
    if screen == "dispatch":
        return f"全量を送るには{full + int(rest > 0)}箱必要"
    return None


def box_count(screen: Screen) -> AgentPlugin:
    def before_generate(ctx: BeforeGenerateInput) -> BeforeGenerateOutput | None:
        reads = ctx.get_reads()
        if len(reads) != 1 or reads[0].tool.name != "stock" or reads[0].args.get("sku") != "A":
            return None
        bottles = confirmed_bottles(reads[0].result)
        if bottles is None:
            return None
        text = describe_boxes(ctx.question, bottles, screen)
        return {"notes": [{"read_index": 0, "text": text}]} if text else None

    return AgentPlugin(id="box-count", hooks=AgentHooks(before_generate=before_generate))
