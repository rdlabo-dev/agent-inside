<!-- text=tools-overview -->
This guide covers the `@tool` decorator, function annotations, and how to extend and test a tool.

<!-- text=tools-schema -->
The SDK builds input and output schemas from type annotations. The `guests` parameter uses Pydantic's `PositiveInt` type to require a positive integer.

<!-- text=tools-definition -->
| Definition | Purpose | Example in `tables` |
| --- | --- | --- |
| Docstring | Tell chat models and MCP clients what the tool does | “Check table availability tonight” |
| `enabled` | Set availability with a boolean or function | `True` lets anyone check availability |
| Parameter annotation | Validate arguments before execution | Require a positive integer for `guests` |
| Return annotation | Validate the return value | Expect a list of time strings. An empty list `[]` is valid when no tables are available |
| Function body | Run the operation with validated arguments | Return `19:00` and `20:00` for four guests, or just `20:00` for six |

```python id=tools-find-tables
def find_tables(guests: int) -> list[str]:
    if guests > 6:
        return []
    return ["19:00", "20:00"] if guests <= 4 else ["20:00"]
```

```diff id=tools-reuse-function
-     if guests > 6:
-         return []
-     return ["19:00", "20:00"] if guests <= 4 else ["20:00"]
+     return find_tables(guests)
```

```python id=tools-context
from dataclasses import dataclass
from typing import Literal

@dataclass
class Context:
    user_id: str
    permission: Literal["none", "readonly", "readwrite"]

context: Context = Context("U1", "readonly")
```

```diff id=tools-restrict-access
- @tool(enabled=True)
+ @tool(enabled=lambda context: context.permission in ("readonly", "readwrite"))
  def tables(guests: PositiveInt) -> list[str]:
      """Check table availability tonight"""
      return find_tables(guests)
```

```python id=tools-call-with-context
times = tables(4, context=context, storage=storage)
print(times)  # ['19:00', '20:00']
```

```python id=tools-test-availability
from pydantic import ValidationError

assert tables(4, context=context, storage=storage) == ["19:00", "20:00"]
assert tables(6, context=context, storage=storage) == ["20:00"]
assert tables(7, context=context, storage=storage) == []
try:
    tables(0, context=context, storage=storage)
except ValidationError:
    pass
else:
    raise AssertionError("The tool accepted a party size of zero")
```

```python id=tools-test-permissions
editor: Context = Context("U1", "readwrite")
denied: Context = Context("U1", "none")

assert tables(4, context=editor, storage=storage) == ["19:00", "20:00"]
try:
    tables(4, context=denied, storage=storage)
except PermissionError:
    pass
else:
    raise AssertionError("The tool allowed a lookup without read access")
```

<!-- text=tools-ownership -->
Check read access in `enabled` and booking ownership in the function body. The keyword-only parameter `context` carries the authenticated user's details and stays out of the tool's input schema.

```python id=tools-get-booking
from typing import TypedDict

class Booking(TypedDict):
    guests: int
    total: int

@tool(enabled=lambda context: context.permission in ("readonly", "readwrite"))
def get_booking(booking_id: str, *, context: Context) -> Booking:
    """Look up the guest count and total in dollars by booking ID"""
    if context.user_id != "U1" or booking_id != "B42":
        raise ValueError("Booking not found")
    return {"guests": 2, "total": 100}
```

```python id=tools-collect-tools
tools = [tables, get_booking]
```

<!-- text=tools-register -->
Pass `tools` to `Agent` or `create_mcp_server()` to register both tools. This example assumes a chat model named `model` and an `authenticated_guest` function that returns a `Context` for an authenticated request.

```python id=tools-register-tools
from agent_inside import Agent
from agent_inside.mcp import create_mcp_server

agent = Agent(model, tools=tools)
app = create_mcp_server(
    "restaurant", version="1", tools=tools,
    context=authenticated_guest, allowed_hosts=["booking.example.com"],
)
```

<!-- text=tools-context -->
- For chat, pass `context` and `storage` as keyword arguments to `agent.run()`.
- For MCP, the `authenticated_guest` function supplied as `context` returns the authenticated user's details for each request.

```python id=tools-public-fields
from typing import TypedDict

from agent_inside import tool

class Wine(TypedDict):
    id: int
    name: str
    price: int
    supplier_id: str

def find_wine(id: int) -> Wine:
    return {"id": id, "name": "Riesling", "price": 3200, "supplier_id": "internal"}

class PublicWine(TypedDict):
    name: str
    price: int

@tool(enabled=True)
def wine(id: int) -> PublicWine:
    """Look up a wine and its public price in JPY."""
    record = find_wine(id)
    return {"name": record["name"], "price": record["price"]}

print(wine(1))  # {'name': 'Riesling', 'price': 3200}
```

<!-- text=tools-field-description -->
Use `Annotated` with Pydantic's `Field(description=...)` in the public return type. Leave the app's `Wine` record and the `wine` function unchanged.

```diff id=tools-describe-price
- from typing import TypedDict
+ from typing import Annotated, TypedDict
+ from pydantic import Field

  class PublicWine(TypedDict):
      name: str
-     price: int
+     price: Annotated[int, Field(description="Per bottle, including tax")]
```
