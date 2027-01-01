from collections.abc import Mapping

from agent_inside import AgentHooks, AgentPlugin, BeforeGenerateInput, BeforeGenerateOutput


def order_status_label(display_question: str, labels: Mapping[str, str]) -> AgentPlugin:
    def before_generate(ctx: BeforeGenerateInput) -> BeforeGenerateOutput | None:
        if ctx.question != display_question:
            return None
        reads = ctx.get_reads()
        if len(reads) != 1 or reads[0].tool.name != "order_status":
            return None
        result = reads[0].result
        status = result.get("status") if isinstance(result, dict) else None
        if isinstance(status, str) and (label := labels.get(status)):
            return {"notes": [{"read_index": 0, "text": f"画面の表示名「{label}」"}]}
        return None

    return AgentPlugin(id="order-status-label", hooks=AgentHooks(before_generate=before_generate))
