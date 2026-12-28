import json

from ._types import Usage


def usage(left, right):
    from ._turn import Turn

    if type(left) is not int or type(right) is not int:
        return None
    try:
        return Turn.usage(left, right)
    except OverflowError:
        return None


class Unreconciled(Usage):
    """Counts from reports that cannot establish a total."""


def _total(counts):
    if isinstance(counts, Unreconciled):
        return None
    summed = usage(counts.input_tokens, counts.output_tokens)
    if counts.total_tokens is None:
        return summed
    total = usage(0, counts.total_tokens)
    return total if total is None or summed is None else max(total, summed)


def record(totals, tokens):
    # Custom models may supply only a total.
    counts = tokens if isinstance(tokens, Usage) else Usage(1, None, None, tokens)
    tokens = _total(counts)
    totals.requests += 1
    totals.input_tokens = usage(totals.input_tokens, counts.input_tokens)
    totals.output_tokens = usage(totals.output_tokens, counts.output_tokens)
    totals.total_tokens = usage(totals.total_tokens, tokens)
    return tokens


class Limit(Exception):
    pass


class PreflightLimit(Limit):
    """Local payload check failed before invoking the client."""


def omit_previous(history, error):
    # Called only for local size checks before a request has been sent.
    if error.args != ("request_size",):
        return False
    removed = False
    for row in history:
        if row.pop("previousReads", None) is not None:
            removed = True
    return removed


def check_request(payload, *, question_bytes=0, total=None, budget=None):
    from ._turn import Turn

    size = len(json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode())
    if reason := Turn.limit_reason(question_bytes, size, total, budget):
        raise PreflightLimit(reason)
