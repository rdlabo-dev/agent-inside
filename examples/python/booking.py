import asyncio
import sys
from contextlib import asynccontextmanager
from copy import deepcopy
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Annotated, Any, AsyncIterator, Literal, TypedDict

from agent_inside import tool
from pydantic import Field


@dataclass
class Guest:
    can_change: bool = False


class Conflict(TypedDict):
    status: Literal["version_conflict"]


# One booking and one guest. Restarting the script resets everything.
current_guests = 2
previews = 0
writes = 0
receipts: dict[str, str] = {}
price = 50


def quote(guests: int, *, context: Guest) -> dict[str, Any]:
    global previews
    previews += 1
    return {
        "revision": str(writes),
        "summary": "Change tonight’s booking?",
        "changes": {
            "guests": {"before": current_guests, "after": guests},
            "total": {"before": current_guests * price, "after": guests * price},
        },
    }


@tool(id="booking.update", enabled=lambda guest: guest.can_change, preview=quote)
def update_booking(
    guests: Annotated[int, Field(ge=1, le=4)], *, context: Guest, action_id: str, revision: str
) -> str | Conflict:
    """Change the number of guests on my booking."""
    global current_guests, writes
    if not context.can_change or not action_id:
        raise PermissionError("Approval required")
    if action_id in receipts:
        return receipts[action_id]
    if revision != str(writes):
        return {"status": "version_conflict"}
    current_guests = guests
    writes += 1
    receipts[action_id] = f"Saved for {guests}"
    return receipts[action_id]


# Single process, sequential calls only. Keep one snapshot per thread.
class Row:
    snapshot: dict[str, Any] | None = None

    async def load(self) -> dict[str, Any] | None:
        return deepcopy(self.snapshot)

    async def save(self, data: dict[str, Any]) -> None:
        self.snapshot = deepcopy(data)


rows: dict[str, Row] = {}


@asynccontextmanager
async def storage(thread_id: str) -> AsyncIterator[Row]:
    yield rows.setdefault(thread_id, Row())


async def main() -> None:
    context = Guest()
    try:
        await update_booking(4, context=context, storage=storage)
    except PermissionError as error:
        if str(error) != "Access denied":
            raise
        print(f"Access denied | previews {previews} | writes {writes}")
    else:
        raise AssertionError("Expected access to be denied")

    # Simulate the host granting access. Never take this flag from user input.
    context.can_change = True
    result = await update_booking(4, context=context, storage=storage)
    while result.status == "pending":
        print(f"pending | {current_guests} guests | writes {writes}")
        party, total = result.changes["guests"], result.changes["total"]
        print(result.summary)
        print(f"{party['before']} guests (${total['before']}) to {party['after']} guests (${total['after']})")
        print("Expires", datetime.fromtimestamp(result.expires_at / 1000, UTC).isoformat())
        for warning in result.warnings or []:
            print(warning)
        print("Type Approve or Reject", flush=True)
        choice = sys.stdin.readline().rstrip("\r\n")
        if choice not in ("Approve", "Reject"):
            break
        result = await update_booking(
            action_id=result.action_id,
            action="approve" if choice == "Approve" else "reject",
            context=context,
            storage=storage,
        )
    print(f"{result.status} | {current_guests} guests | writes {writes}")


asyncio.run(main())
