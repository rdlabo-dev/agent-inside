from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from typing import Annotated, TypedDict

from agent_inside import AgentHooks, AgentPlugin, BeforeGenerateInput, tool
from pydantic import Field
from stock import Count, Inventory, Order, Product, Quantity, Unit, can_read
from stock import stock as original


def shop(value: int | str, selected: int) -> bool:
    return value == selected or value == str(selected)


def counter(value: int | str, selected: int) -> bool:
    return value == selected


@dataclass
class Session(Inventory):
    selected: Order | None
    accepts: Callable[[int | str, int], bool]


class ConfirmQuantity(Exception):
    pass


class Result(TypedDict):
    quantity: Quantity
    count: Count


TextQuantity = Annotated[str, Field(pattern=r"^[1-8]$")]


@tool(id="stock.request", enabled=can_read)
def stock(sku: Product, unit: Unit, quantity: Quantity | TextQuantity, *, context: Session) -> Result:
    """Count stock for one product and sale unit."""
    selected = context.selected
    if (
        not selected
        or selected["sku"] != sku
        or selected["unit"] != unit
        or not context.accepts(quantity, selected["quantity"])
    ):
        raise ConfirmQuantity
    amount = int(quantity)
    count = original(sku, unit, amount, context=context)
    return {"quantity": amount, "count": count}


async def request_stock(context: Session, run: Callable[[AgentPlugin], Awaitable[object]]):
    ask = {"kind": "ask", "question": "商品・単位・数量を確認してください。"}
    if not context.selected:
        return ask
    receipt = None

    def observe(ctx: BeforeGenerateInput):
        nonlocal receipt
        receipt = next((r.result for r in ctx.get_reads() if r.tool.name == "stock"), None)

    try:
        await run(AgentPlugin(id="check-stock", hooks=AgentHooks(before_generate=observe)))
    except ConfirmQuantity:
        return ask
    if not context.allowed:
        return {"kind": "locked"}
    if receipt is None:
        return ask
    return {"kind": "answer", "stock": receipt}
