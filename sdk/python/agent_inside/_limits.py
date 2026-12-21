import json


def usage(left, right):
    from ._turn import Turn

    if type(left) is not int or type(right) is not int:
        return None
    try:
        return Turn.usage(left, right)
    except OverflowError:
        return None


class Limit(Exception):
    pass


def check_request(payload, *, question_bytes=0, total=None, budget=None, ensure_ascii=True):
    from ._turn import Turn

    size = len(json.dumps(payload, ensure_ascii=ensure_ascii).encode())
    if not Turn.allows(question_bytes, size, total, budget):
        raise Limit
