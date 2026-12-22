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


def lookup(*, context, action_id):
    return context.receipt(action_id)


@tool(id="booking.update", enabled=lambda booking: booking.can_change, preview_in_chat=preview, reconcile=lookup)
def update(guests: int, *, context, revision=None, action_id=None) -> Receipt:
    """Change the number of guests on the selected booking"""
    if revision is None and action_id is None:
        approval = context.approval
        revision, action_id = approval.revision, approval.action_id
    if not revision or not action_id:
        raise ValueError("Missing approval")
    return context.change(guests, revision, action_id)


class Current(TypedDict):
    guests: int
    totalJPY: int


@tool(enabled=lambda booking: booking.can_change)
def booking(*, context) -> Current:
    """Read the current guest count and total price of my booking"""
    _, guests = context.current()
    return {"guests": guests, "totalJPY": tables(guests)["totalJPY"]}


booking_tools = [tables, booking, update]
