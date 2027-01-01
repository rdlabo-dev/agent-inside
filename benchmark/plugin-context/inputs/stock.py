from collections.abc import Callable
from dataclasses import dataclass
from typing import Annotated, Literal, TypedDict

from agent_inside import tool
from pydantic import Field

Quantity = Annotated[int, Field(ge=1, le=8)]
Unit = Literal["box", "item"]
Product = Annotated[str, Field(min_length=1)]
Count = Annotated[int, Field(ge=0)]


class Order(TypedDict):
    sku: Product
    unit: Unit
    quantity: Quantity


@dataclass
class Inventory:
    allowed: bool
    count: Callable[[Order], int]


def can_read(inventory: Inventory) -> bool:
    return inventory.allowed


@tool(id="stock.strict", enabled=can_read)
def stock(sku: Product, unit: Unit, quantity: Quantity, *, context: Inventory) -> Count:
    """Count stock for one product and sale unit."""
    return context.count({"sku": sku, "unit": unit, "quantity": quantity})
