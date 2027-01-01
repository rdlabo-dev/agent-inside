import re


def packing_request(question: str, default_size: int | None) -> tuple[str, int] | None:
    """These are this shop's phrases. An explicit size takes precedence."""
    if custom := re.fullmatch(r"([A-Z])を([1-9][0-9]{0,3})本ずつ詰めると何箱？", question):
        return custom[1], int(custom[2])
    normal = re.fullmatch(r"([A-Z])は何箱になる？", question)
    if normal and type(default_size) is int and 1 <= default_size < 2**53:
        return normal[1], default_size
    return None


def confirmed_bottles(result: object) -> int | None:
    if not isinstance(result, dict) or result.get("confirmed") is not True:
        return None
    count = result.get("bottles")
    if type(count) is not int or not 0 <= count < 2**53:
        return None
    return count


def packing_text(result: object, size: int) -> str | None:
    count = confirmed_bottles(result)
    if count is None:
        return None
    boxes, rest = divmod(count, size)
    return f"{size}本入りで{boxes}箱、端数{rest}本"
