# Tool · Python

A read tool is a function you can call directly. Pass the same function to an [agent](agent.md) or an [MCP server](mcp.md) when you want another caller to use it.

```sh
python -m pip install agent-inside
```

The wheel supports standard CPython 3.12+ on Linux (glibc 2.17+, x86-64 or arm64), macOS arm64 and Windows x86-64.

## Read

Save this as `lookup.py` and run `python lookup.py`. No model or API key is required.

<!-- quickstart python -->

```python
from agent_inside import tool

@tool(enabled=True)
def tables(guests: int) -> list[str]:
    """Find tables tonight"""
    if guests < 1:
        raise ValueError("Expected a positive guest count")
    return ["19:00", "20:00"] if guests <= 4 else ["20:00"]

times = tables(4)
print(", ".join(times))  # 19:00, 20:00
```

The lookup returns two times for four guests. For six, `tables(6)` returns only `["20:00"]`.

## @tool()

The function name becomes the tool name for chat and MCP.

| Definition | Purpose |
| --- | --- |
| Docstring | Required when registering a tool with chat or MCP. Direct calls can omit it. |
| Parameter annotations | Validate arguments supplied by the caller. |
| Return annotation | Validate the public result. |
| Function body | Call your service with validated arguments. |
| `enabled` | [Control access](#context-and-permissions) for each caller. |

## Schemas

For records, a [TypedDict](../../test/tools.py) can expose available times and prices while excluding private notes.

The SDK preserves Pydantic `Annotated` constraints, validators and serializers. Direct Python calls use parameter names and return validated Python values. Agent and MCP callers use the schema's input aliases and receive serialized results. Check existing annotations when upgrading, especially any validators or aliases that were previously ignored. Use side-effect-free validators and default factories. Approval can validate again when resuming.

Use one unique, nonblank string per input alias. For example, `quantity: Annotated[int, Field(validation_alias="units")]` accepts `quantity=2` in Python and `{"units": 2}` over MCP. Approval stores the original JSON and validates it again when restoring the proposal. Alias paths and choices are unsupported.

Keep the caller's `context` keyword-only. The SDK supplies it separately from model arguments.

## Context and permissions

| `enabled` | Direct read | Chat | MCP |
| --- | --- | --- | --- |
| Omitted | Allowed | Available | Registration fails |
| `True` | Allowed | Available | Available |
| `False` | Denied | Hidden | Hidden |
| Predicate | Allowed if true | Visible if true | Visible if true |

Use `True` for public data. For private bookings, derive [`context`](../guides/context.md) from the signed-in guest and recheck access in your service.

```python
@tool(enabled=lambda ctx: ctx.allowed)
def booking(*, context) -> str:
    """Read my booking time"""
    return context.time

booking(context=context)
```

## Actions

Actions request approval by default. Pass scoped `storage` to the function or agent. Only set `preview=False` in trusted host code when the app authorizes immediate execution.

| Option | Purpose |
| --- | --- |
| `id` | Give each action a stable ID such as `booking.update`. Reads may omit it. |
| `preview` | Show the change to the person deciding. |

For estimates, register a read that returns the price. Each agent or MCP server rejects duplicate IDs, including IDs on reads. See the [action definition](approval.md#define-an-action) and [Python reference](../reference/python.md#tool).

Always await actions. Direct reads keep the original function’s sync or async calling convention.

To allow immediate execution, give the keyword-only `revision` and `action_id` parameters defaults and handle their absence.

## Request approval

[Submit a form without a model](approval.md#request-approval-from-a-form) or [use chat](approval.md#request-approval-from-chat). Both use the same [confirmation and recovery flow](approval.md#confirm-or-decline).

Return a nonblank `summary`, a nonblank private `revision` and a nonempty `changes` object from the preview. Optional `warnings` are an array of strings. The serialized preview must fit in 16 KiB.

Submit JSON arguments. Validators can produce Pydantic models, dates, datetimes and finite decimals. Keep validators deterministic. Approval reconstructs the values from saved arguments and checks the offer again.

Enable DEBUG on the `agent_inside.tools` logger to trace direct reads and actions. Async handlers use Python task cancellation.

### Version conflicts

If the revision changed and nothing was written, return `{"status":"version_conflict"}`. The caller receives `{"status":"not_executed"}`. Get a fresh preview and ask again.

Immediate calls supply no approved revision or action ID. Use [thread approval](approval.md) for durable recovery.
