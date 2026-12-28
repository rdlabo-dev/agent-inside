import json

from ._types import Usage


class _InvalidUsage(Usage):
    """A provider supplied a malformed count rather than omitting it."""


def usage(left, right):
    from ._turn import Turn

    if type(left) is not int or type(right) is not int:
        return None
    try:
        return Turn.usage(left, right)
    except OverflowError:
        return None


def record(totals, tokens, *, budget=None):
    # Custom models may supply only a total.
    counts = tokens if isinstance(tokens, Usage) else Usage(1, None, None, tokens)
    tokens = usage(0, counts.total_tokens)
    totals.requests += 1
    totals.input_tokens = usage(totals.input_tokens, counts.input_tokens)
    totals.output_tokens = usage(totals.output_tokens, counts.output_tokens)
    totals.total_tokens = usage(totals.total_tokens, tokens)
    if budget is not None and (
        isinstance(counts, _InvalidUsage) or (counts.total_tokens is not None and tokens is None)
    ):
        raise Limit("token_budget")
    return tokens


class Limit(Exception):
    pass


class PreflightLimit(Limit):
    """Local payload check failed before invoking the client."""


def omit_optional(history, error, tools=None):
    # Called only for local size checks before a request has been sent.
    if error.args != ("request_size",):
        return False
    removed = False
    for row in history:
        if row.pop("previousReads", None) is not None:
            removed = True
    if removed:
        return True
    # Only built-in adapters append output hints. The validation schema stays on the tool.
    for spec in (tools or {}).values():
        if spec.pop("outputSchema", None) is not None:
            removed = True
    return removed


def check_request(payload, *, question_bytes=0, total=None, budget=None):
    from ._turn import Turn

    size = len(json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode())
    if reason := Turn.limit_reason(question_bytes, size, total, budget):
        raise PreflightLimit(reason)
