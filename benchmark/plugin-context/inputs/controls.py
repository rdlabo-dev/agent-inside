from typing import Annotated

from agent_inside import AgentError, AgentHooks, AgentPlugin, tool
from apps import ConfirmQuantity
from pydantic import BeforeValidator
from stock import Count, Inventory, Order, Product, Quantity, Unit, can_read
from stock import stock as original

suggestion = "数量が文字列なら照会せず、利用者に数量を確認してください。"


def advise_only(hide: bool) -> AgentPlugin:
    def before_generate(ctx):
        if hide:
            return {"active_tools": [], "context": suggestion}
        return {"context": suggestion}

    return AgentPlugin(id="ask-quantity", hooks=AgentHooks(before_generate=before_generate))


async def ask_on_limit(run):
    try:
        await run()
    except AgentError as error:
        if error.reason == "max_steps":
            raise ConfirmQuantity from error
        raise


def on_retry(ctx):
    if ctx.step > 0 and not ctx.get_reads():
        return {"active_tools": []}


hide_retry = AgentPlugin(id="hide-retry", hooks=AgentHooks(before_generate=on_retry))


def preprocess(selected: Order):
    def normalize(value):
        return selected["quantity"] if value == str(selected["quantity"]) else value

    @tool(id="stock.preprocessed", enabled=can_read)
    def stock(
        sku: Product,
        unit: Unit,
        quantity: Annotated[Quantity, BeforeValidator(normalize)],
        *,
        context: Inventory,
    ) -> Count:
        """Count stock for one product and sale unit."""
        if {"sku": sku, "unit": unit, "quantity": quantity} != selected:
            raise ValueError("Outside this selection")
        return original(sku, unit, quantity, context=context)

    return stock
