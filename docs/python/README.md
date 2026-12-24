# Quick Start · Python

A guest with a booking for two asks “How much for four?” At $50 per guest, the answer is `$200`. Define the calculation once and use it directly in your app, in chat or through MCP. None of these calls changes the booking.

## 1. Call a tool directly

`@tool()` makes your Python function available to chat and MCP. The caller supplies the number of guests. Your app supplies the price and the guest’s permissions in `context`. This direct call needs no model or API key.

<!-- quickstart python -->

```python
from types import SimpleNamespace
from agent_inside import memory_storage, tool

context = SimpleNamespace(can_view_prices=True, price_per_guest=50)
storage = memory_storage()

@tool(id="booking.quote", enabled=lambda guest: guest.can_view_prices)
def quote_booking(guests: int, *, context: SimpleNamespace) -> str:
    """Estimate the booking total in dollars for a given number of guests."""
    if guests < 1:
        raise ValueError("Expected a positive guest count")
    return f"${guests * context.price_per_guest}"

result = quote_booking(4, context=context, storage=storage)
print(result)  # $200
```

Before calculating the total, the SDK checks `enabled` against the current `context`. If `can_view_prices` is false, the call stops before the guest sees a price.

The parameter and return annotations tell the SDK what to validate. They also help a model see that this tool takes a guest count and returns a price as text.

## 2. Use the tool in chat

With a [configured model](models.md#connect-a-model), the guest can ask in their own words. The model turns “four” into `guests=4`. `quote_booking` still calculates the price.

```python
from agent_inside import Agent

agent = Agent(model, tools=[quote_booking])
reply = await agent.run("How much for four guests?", context=context, storage=storage)
if reply.status == "completed":
    print(reply.output)
```

The reply should say that four guests cost $200. Chat uses `storage` to save the conversation. The direct calculation leaves it untouched.

## 3. Expose the tool over MCP

An MCP client can call `quote_booking` with `{"guests": 4}`. Your app’s `authenticated_guest` resolves the caller’s context on each request. `storage_for` selects storage for that guest.

```python
from agent_inside.mcp import create_mcp_server

app = create_mcp_server(
    "restaurant", version="1", tools=[quote_booking],
    context=authenticated_guest, storage=storage_for,
    allowed_hosts=["booking.example.com"],
)
```

The server checks access and returns the same `$200` quote without calling a model or opening the store.

## What if the guest wants to change the booking?

“Change my booking to four” would raise the bill from $100 to $200. [Approval](approval.md) shows how to present that change and wait for the guest’s decision before saving it.

[Tool options](tools.md) · [Storage](storage.md) · [Chat](agent.md) · [MCP](mcp.md)
