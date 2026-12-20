# Get a typed answer

In [first.py](README.md), add this definition above `main`. For a complete HTTP route, see the
[inventory example](../../examples/python/screen.py).

```python
from typing import TypedDict

class Availability(TypedDict):
    message: str
    options: list[str]

async def availability(agent):
    result = await agent.run("Which tables are available for four tonight?", output=Availability)
    if result.finish_reason != "completed":
        raise RuntimeError(result.finish_reason)
    return result.output
```

Inside `async with connect() as model:`, replace the thread and question loop
with `print((await availability(agent))["options"])`. For four guests, expect `options` to contain 7 pm and 8 pm. Check availability
again before booking. The schema validates the shape of the answer.

The model receives JSON instructions. Invalid JSON or a schema mismatch
uses the remaining step and token allowance to request a correction.
The model reviews tool calls before dispatch. Ordinary replies skip model review.
On exhaustion, check `finish_reason`. Invalid answers stay out of history.
A successful model answer keeps its JSON
in `text` and its parsed value in `output`. Approval interruptions and
application write receipts have no structured model answer. A declined
write returns a host notice in `text` and leaves `output` as `None`. Check the
finish reason.

Use [a thread](conversations.md) to carry completed answers into later turns.
