from typing import Annotated, Literal, TypedDict

from agent_inside import tool
from pydantic import Field


@tool(enabled=True)
def tables(guests: int) -> list[str]:
    """Find tables tonight"""
    if guests < 1:
        raise ValueError("Expected at least one guest")
    if guests > 6:
        return []
    return ["7 pm", "8 pm"] if guests <= 4 else ["8 pm"]


tools = [tables]


class Booking:
    def __init__(self):
        self.saved = {"guests": 2, "total": 100}
        self.price = 50
        self.version = 1
        self.receipts = {}

    def change_price(self):
        self.price = 55
        self.version += 1


class Receipt(TypedDict):
    status: Literal["completed"]
    text: str


def quote(guests, *, context):
    return {
        "revision": str(context.version),
        "summary": "Change the number of guests?",
        "changes": {
            "guests": {"before": context.saved["guests"], "after": guests},
            "total": {"before": context.saved["total"], "after": guests * context.price},
        },
    }


def lookup(*, context, action_id):
    return context.receipts.get(action_id, "not_executed")


@tool(id="booking.update", preview=quote, reconcile=lookup)
def update(guests: Annotated[int, Field(ge=1, le=4)], *, context, revision, action_id) -> Receipt:
    """Change the number of guests on my booking"""
    if not revision or not action_id:
        raise ValueError("Missing approval")
    if action_id in context.receipts:
        return context.receipts[action_id]
    if revision != str(context.version):
        return {"status": "version_conflict"}
    total = guests * context.price
    context.saved = {"guests": guests, "total": total}
    context.version += 1
    receipt = {
        "status": "completed",
        "text": f"Your booking has been updated to {guests} guests. The total is ${total}.",
    }
    context.receipts[action_id] = receipt
    return receipt
