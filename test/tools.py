from typing import Annotated, TypedDict

from agent_inside import tool
from pydantic import Field

calls = []
booking_calls = 0


class Availability(TypedDict):
    times: list[str]
    totalJPY: Annotated[int, Field(description="Total including tax")]


@tool(enabled=True)
def tables(guests: int) -> Availability:
    """Find available times and total price tonight"""
    if guests < 1:
        raise ValueError("Expected a positive guest count")
    calls.append(guests)
    return {
        "times": ["19:00", "20:00"] if guests <= 4 else ["20:00"],
        "totalJPY": 5000 * guests,
        "privateNote": "private",
    }


@tool(enabled=lambda ctx: ctx.allowed)
def booking(*, context) -> list[str]:
    """My private booking"""
    global booking_calls
    booking_calls += 1
    return ["19:00"]
