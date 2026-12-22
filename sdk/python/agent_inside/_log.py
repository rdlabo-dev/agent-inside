import logging
from time import perf_counter


def emit(logger, level, start, event, **fields):
    if logger is None:
        return
    try:
        elapsed = round((perf_counter() - start) * 1000)
        entry = {"event": event, "durationMs": elapsed, **{k: v for k, v in fields.items() if v is not None}}
        parts = [
            "agent-inside",
            fields.get("operation"),
            event,
            fields.get("tool"),
            fields.get("verdict"),
            fields.get("finishReason"),
            fields.get("actionStatus"),
            fields.get("limitReason"),
            f"{elapsed}ms",
        ]
        if fields.get("failed"):
            parts.append("failed")
        for key in ("tokens", "totalTokens"):
            if key in entry:
                parts.append(f"{entry[key]} tokens")
        logger.log(level, " ".join(filter(None, parts)), extra={"agent_inside": entry})
    except Exception:  # noqa: BLE001 - a diagnostic sink must never affect dispatch or recovery
        pass


async def observe(logger, event, tool, work):
    if logger is None:
        return await work
    start = perf_counter()
    try:
        value = await work
    except BaseException:
        emit(logger, logging.ERROR, start, event, tool=tool, failed=True)
        raise
    emit(logger, logging.DEBUG, start, event, tool=tool)
    return value


def finish(logger, start, operation, result):
    reason = result.finish_reason
    level = logging.INFO if reason in ("completed", "interrupted") else logging.WARNING
    emit(
        logger,
        logging.ERROR if reason == "error" else level,
        start,
        "turn",
        operation=operation,
        finishReason=reason,
        actionStatus=result.action_status,
        limitReason=result.limit_reason,
        totalTokens=result.total_tokens,
    )
