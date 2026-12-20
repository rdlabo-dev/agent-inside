"""Shared JSON encoding and sync or async callback invocation."""

import asyncio
import inspect
import json
from contextlib import asynccontextmanager, nullcontext

from ._contracts import _attach_usage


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
    options["limits"] = limits.copy()
    if "timeout_ms" not in limits:
        return nullcontext()
    delay = limits["timeout_ms"]
    if not 1 <= delay <= 2**31 - 1:
        raise ValueError("invalid_limit")
    return _timeout(delay)


@asynccontextmanager
async def _timeout(milliseconds):
    try:
        async with asyncio.timeout(milliseconds / 1000):
            yield
    except TimeoutError as error:
        if isinstance(error.__cause__, asyncio.CancelledError) and hasattr(error.__cause__, "usage"):
            _attach_usage(error, error.__cause__.usage)
        raise
