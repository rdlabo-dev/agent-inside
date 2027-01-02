import logging
from functools import wraps
from inspect import isawaitable, iscoroutinefunction, markcoroutinefunction
from time import perf_counter

# Prevent logging.lastResort from writing direct tool failures to stderr.
logging.getLogger("agent_inside.tools").addHandler(logging.NullHandler())

# Turn logs and MCP retain the stored receipt names.
RECEIPT_STATUS = {"executed": "completed", "rejected": "declined", "not_executed": "not_executed"}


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
            fields.get("purpose"),
            fields.get("tier"),
            fields.get("classification"),
            fields.get("compressionOutcome"),
            fields.get("finishReason"),
            fields.get("actionStatus"),
            fields.get("limitReason"),
            f"{elapsed}ms",
        ]
        if fields.get("failed"):
            parts.append("failed")
        if fields.get("reviewFailures"):
            parts.append(f"reviewFailures={fields['reviewFailures']}")
        for key in ("tokens", "totalTokens"):
            if key in entry:
                parts.append(f"{entry[key]} tokens")
        logger.log(level, " ".join(filter(None, parts)), extra={"agent_inside": entry})
    except Exception:  # noqa: BLE001 - a diagnostic sink must never affect dispatch or recovery
        pass


def direct_call(fn, event, name):
    """Keep Python function arguments and sync returns intact when tracing direct calls."""
    logger = logging.getLogger("agent_inside.tools")

    @wraps(fn)
    def call(*args, **kwargs):
        if not logger.isEnabledFor(logging.DEBUG):
            return fn(*args, **kwargs)
        start = perf_counter()
        try:
            result = fn(*args, **kwargs)
        except BaseException:
            emit(logger, logging.ERROR, start, event, tool=name, failed=True)
            raise
        if isawaitable(result):
            return observe(logger, event, name, result, start)
        emit(logger, logging.DEBUG, start, event, tool=name)
        return result

    return markcoroutinefunction(call) if iscoroutinefunction(fn) else call


async def observe(logger, event, tool, work, start=None):
    if logger is None:
        return await work
    if start is None:
        start = perf_counter()
    try:
        value = await work
    except BaseException:
        emit(logger, logging.ERROR, start, event, tool=tool, failed=True)
        raise
    emit(logger, logging.DEBUG, start, event, tool=tool)
    return value


def finish(logger, start, operation, result, total, review_failures):
    from ._types import _Stop

    action = None
    detail = None
    if isinstance(result, _Stop):
        reason, detail = result.reason, result.limit_reason
    else:
        status = result.status if result and result.status else "completed"
        action = RECEIPT_STATUS.get(status)
        reason = "completed" if action else status
    level = logging.INFO if reason in ("completed", "pending") else logging.WARNING
    emit(
        logger,
        logging.ERROR if reason == "error" else level,
        start,
        "turn",
        operation=operation,
        finishReason=reason,
        actionStatus=action,
        limitReason=detail,
        totalTokens=total,
        reviewFailures=review_failures or None,
    )
