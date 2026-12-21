"""Shared JSON encoding and sync or async callback invocation."""

import asyncio
import inspect
import json
from contextlib import asynccontextmanager, nullcontext

from ._contracts import _attach_usage
from ._limits import MAX_STEPS, MIN_TOOL_OUTPUT_BYTES

# None marks a ceiling applied by the host before calling the runtime.
_LIMITS = {
    "token_budget": "maxTokens",
    "max_steps": "maxSteps",
    "max_parallel_reads": "maxParallelReads",
    "max_retries": "maxRetries",
    "max_tool_output_bytes": "maxToolOutputBytes",
    "max_output_tokens": None,
    "timeout_ms": None,
}


def _nonblank(value):
    return isinstance(value, str) and bool(value.strip())


def _wire(value):
    return json.dumps(value, ensure_ascii=False, allow_nan=False, separators=(",", ":"))


def _optional_keyword(fn, name, value):
    """Only pass host metadata when the callback explicitly requests it."""
    try:
        param = inspect.signature(fn).parameters.get(name)
    except (TypeError, ValueError):
        return {}
    return {name: value} if param and param.kind == param.KEYWORD_ONLY else {}


async def _invoke(fn, /, *args, **kwargs):
    result = fn(*args, **kwargs)
    return await result if inspect.isawaitable(result) else result


def _deadline(options):
    """Capture the per-turn ceilings before waiting for the thread lock."""
    if "limit_tokens" in options:
        raise TypeError("Use limits['token_budget'] instead of limit_tokens")
    limits = options.get("limits")
    if limits is None:
        return nullcontext()
    if not isinstance(limits, dict) or any(type(n) is not int or n < 0 or n >= 2**53 for n in limits.values()):
        raise ValueError("invalid_limit")
    if (
        limits.keys() - _LIMITS.keys()
        or limits.get("max_steps", 0) > MAX_STEPS
        or limits.get("max_parallel_reads") == 0
        or limits.get("max_output_tokens") == 0
        or limits.get("max_tool_output_bytes", MIN_TOOL_OUTPUT_BYTES) < MIN_TOOL_OUTPUT_BYTES
    ):
        raise ValueError("invalid_limit")
    options["limits"] = limits.copy()
    if "timeout_ms" not in limits:
        return nullcontext()
    delay = limits["timeout_ms"]
    if not 1 <= delay <= 2**31 - 1:
        raise ValueError("invalid_limit")
    return _timeout(delay)


class _TurnTimeout(TimeoutError):
    """The SDK deadline expired, distinct from a timeout raised by the host."""


@asynccontextmanager
async def _timeout(milliseconds):
    deadline = asyncio.timeout(milliseconds / 1000)
    try:
        async with deadline:
            yield deadline.when()
    except TimeoutError as error:
        if not deadline.expired() or not isinstance(error.__cause__, asyncio.CancelledError):
            raise
        timeout = _TurnTimeout()
        if hasattr(error.__cause__, "usage"):
            _attach_usage(timeout, error.__cause__.usage)
        raise timeout from error.__cause__
