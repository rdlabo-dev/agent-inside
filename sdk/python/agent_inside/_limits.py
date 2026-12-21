import json


def token_count(value):
    return type(value) is int and 0 <= value < 2**53


class Limit(Exception):
    pass


def check_request(payload, *, question_bytes=0, total=None, budget=None, ensure_ascii=True):
    from ._turn import Turn

    size = len(json.dumps(payload, ensure_ascii=ensure_ascii).encode())
    if not Turn.allows(question_bytes, size, total, budget):
        raise Limit
