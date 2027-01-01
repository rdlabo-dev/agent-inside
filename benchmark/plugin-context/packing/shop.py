import re

from rules import packing_request


def shop_request(question: str, box: int | None, shipping_case: int | None) -> tuple[str, int] | None:
    """A shipping case can be different from a gift box, even for the same SKU."""
    local = re.fullmatch(r"([A-Z])、箱に詰めたら何ケース分？", question)
    if not local:
        return packing_request(question, box)
    if type(shipping_case) is not int or not 1 <= shipping_case < 2**53:
        return None
    return local[1], shipping_case
