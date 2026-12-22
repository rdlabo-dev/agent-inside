from typing import TypedDict

from agent_inside import tool

RED_STOCK = 12


class Stock(TypedDict):
    count: int


@tool(enabled=True)
def stock(sku: str) -> Stock:
    """Check stock"""
    return {"count": RED_STOCK if sku == "red" else 0}


def quote(sku: str, *, context):
    before = stock(sku)["count"]
    if not before:
        raise ValueError("Out of stock")
    return {
        "revision": "1",
        "summary": f"Reserve one {sku} bottle?",
        "changes": {"available": {"before": before, "after": before - 1}},
    }


@tool(id="order.update", enabled=True, preview_in_chat=quote, reconcile=lambda **_: "not_executed")
def reserve(sku: str, *, context, revision, action_id) -> Stock:
    """Reserve a bottle"""
    raise RuntimeError("This walkthrough never writes")


tools = [stock, reserve]
