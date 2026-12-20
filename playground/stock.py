from typing import TypedDict

from agent_inside import tool


class Stock(TypedDict):
    count: int


inventory = {"red": 12, "blue": 8}


@tool(enabled=True)
def stock(sku: str) -> Stock:
    """Check wine inventory by SKU"""
    return {"count": inventory.get(sku, 0)}


tools = [stock]
