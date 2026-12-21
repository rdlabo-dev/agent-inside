from typing import Literal, TypedDict

from agent_inside import tool
from tools import tables


def preview(guests: int, *, context):
    if type(guests) is not int or not 1 <= guests <= 4:
        raise ValueError("No table at 19:00")
    version, before = context.current()
    return {
        "revision": str(version),
        "summary": "Change tonight’s 19:00 booking?",
        "changes": {
            "guests": {"before": before, "after": guests},
            "totalJPY": {
                "before": tables(before)["totalJPY"],
                "after": tables(guests)["totalJPY"],
            },
        },
    }


class Receipt(TypedDict):
    status: Literal["completed"]
    text: str


def lookup(*, context, idempotency_key):
    return context.receipt(idempotency_key)


@tool(enabled=lambda booking: booking.can_change, preview_in_chat=preview, reconcile=lookup)
def update(guests: int, *, context, expected_version, idempotency_key) -> Receipt:
    """Change the number of guests on the selected booking"""
    return context.change(guests, expected_version, idempotency_key)


class Current(TypedDict):
    guests: int
    totalJPY: int


@tool(enabled=lambda booking: booking.can_change)
def booking(*, context) -> Current:
    """Read the current guest count and total price of my booking"""
    _, guests = context.current()
    return {"guests": guests, "totalJPY": tables(guests)["totalJPY"]}


booking_tools = [tables, booking, update]
