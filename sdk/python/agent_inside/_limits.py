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


def record(totals, tokens):
    # Custom models may supply only a total.
    counts = tokens if isinstance(tokens, Usage) else Usage(1, None, None, tokens)
    tokens = usage(0, counts.total_tokens)
    totals.requests += 1
    totals.input_tokens = usage(totals.input_tokens, counts.input_tokens)
    totals.output_tokens = usage(totals.output_tokens, counts.output_tokens)
    totals.total_tokens = usage(totals.total_tokens, tokens)
    invalid = isinstance(counts, _InvalidUsage) or (counts.total_tokens is not None and tokens is None)
    return tokens, invalid


class Limit(Exception):
    pass


class PreflightLimit(Limit):
    """Local payload check failed before invoking the client."""


class RebuildRequest(PreflightLimit):
    """A hook changed a checked request before it reached the provider."""


def compact_json(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"))


def omit_optional(kwargs, error, question_bytes, tools, system):
    from ._turn import Turn

    if error.args != ("request_size",):
        return False
    history = kwargs["history"]
    specs = tools.values() if tools else ()
    key = Turn.request_omission(
        question_bytes,
        any("previousReads" in row for row in history),
        any("outputSchema" in spec for spec in specs),
        kwargs["system"] != system,
    )
    if key is None:
        return False
    if key == "hintedGenerate":
        kwargs["system"] = system
    else:
        for row in history if key == "previousReads" else specs:
            row.pop(key, None)
    return True


def check_request(payload, *, question_bytes=0, total=None, budget=None, on_ready=None, prepare=None):
    from ._turn import Turn

    size = len(compact_json(payload).encode())
    if reason := Turn.limit_reason(question_bytes, size, total, budget):
        failure = PreflightLimit(reason)
        failure.size = size
        raise failure
    if prepare is not None and prepare():
        raise RebuildRequest
    if on_ready is not None:
        on_ready()
