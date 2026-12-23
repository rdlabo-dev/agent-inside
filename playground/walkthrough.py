from typing import TypedDict

from agent_inside import tool

RED_STOCK = 12


class Stock(TypedDict):
    count: int


@tool(enabled=True)
def stock(sku: str) -> Stock:
    """Check stock"""
    return {"count": RED_STOCK if sku == "red" else 0}


class Remaining(TypedDict):
    available: int


@tool()
def estimate(sku: str) -> Remaining:
    """Check remaining stock after reserving one bottle"""
    before = stock(sku)["count"]
    if not before:
        raise ValueError("Out of stock")
    return {"available": before - 1}


def quote(sku: str, *, context):
    after = estimate(sku)["available"]
    return {
        "revision": "1",
        "summary": f"Reserve one {sku} bottle?",
        "changes": {"available": {"before": after + 1, "after": after}},
    }


@tool(id="order.update", enabled=True, preview=quote)
def reserve(sku: str, *, context, revision, action_id) -> Stock:
    """Reserve a bottle"""
    raise RuntimeError("This walkthrough never writes")


tools = [stock, estimate, reserve]
