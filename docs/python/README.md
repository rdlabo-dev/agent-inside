# Tool · Python

A read tool is a function you can call directly. Pass the same function to an [agent](agent.md) or an [MCP server](mcp.md) when you want another caller to use it.

```sh
python -m pip install agent-inside==0.3.0
```

The wheel supports standard CPython 3.12+ on Linux (glibc 2.17+, x86-64 or arm64), macOS arm64 and Windows x86-64.

## Read

Save this as `lookup.py` and run `python lookup.py`. No model or API key is required.

<!-- quickstart -->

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
| Docstring | Tell the model when to use the tool. |
| Parameter annotations | Validate arguments supplied by the caller. |
| Return annotation | Validate the public result. |
| Function body | Call your service with validated arguments. |
| `enabled` | [Control access](#context-and-permissions) for each caller. |

## Schemas

For records, a [TypedDict](../../test/tools.py) can expose available times and prices while excluding private notes.

The SDK preserves Pydantic `Annotated` constraints, validators and serializers. Direct Python calls use parameter names and return validated Python values. Agent and MCP callers use the schema's input aliases and receive serialized results. Check existing annotations when upgrading, especially any validators or aliases that were previously ignored. Use side-effect-free validators and default factories. Approval can validate again when resuming.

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

Agents and MCP require approval for changes. Calling an action as a function executes it immediately by default.

| Option | Purpose |
| --- | --- |
| `id` | Give each action a stable ID such as `booking.update`. Reads may omit it. |
| `preview` | Show the change to the person deciding. |
| `preview_in_chat` | Also let the model request a read-only estimate. |
| `reconcile` | Look up the receipt by action ID if the reply is lost. |

Choose one preview option. Supply `reconcile` for agents and MCP. Each agent or MCP server rejects duplicate IDs, including IDs on reads. See the [action definition](approval.md#define-an-action) and [Python reference](../reference/python.md#tool).

## Preview and save on one endpoint

For a form with its own approval flow, set preview mode in server code. Supply the authenticated booking as context. Accept only the input and optional hash from the client.

```python
def quote(guests, *, context):
    return context.quote(guests)


@tool(id="booking.update", enabled=lambda booking: booking.can_change, preview=quote)
def update(guests: int, *, context) -> int:
    return context.save(guests)


async def submit(booking, guests, received_hash=None):
    return await update(guests, context=booking, preview=True, hash=received_hash)
```

1. Omit the hash to get `{preview, hash}`. Show the summary, changes and any warnings. The revision stays private.
2. After confirmation, submit the same input and hash. A match executes once per call without running the preview again and returns the validated output. A mismatch returns a fresh preview. Keep the preview response shape distinct from your output.
3. Recheck access, target and current terms in your service before writing. The hash covers the tool ID and validated JSON input. Anyone can compute it. It proves neither consent nor freshness and cannot prevent replays.

If the change handler returns `{"status":"version_conflict"}`, the direct call returns only `{"status":"not_executed"}`. Refresh the record and ask for a new decision. The success schema applies only to completed writes.

Every preview must return a nonblank `summary`, a nonblank private `revision` and a nonempty `changes` object. Optional `warnings` are strings in an array. The serialized preview is limited to 16 KiB. Invalid previews cannot issue a hash.

Preview mode uses the same normalized JSON input for the hash, preview and execution. Use string keys and explicit arrays when order matters. Keep the same SDK on both requests.

Direct calls check `enabled` and validate input and execution output. They supply no managed revision or action ID. Your app owns approval and duplicate submission handling. Use [thread approval](approval.md) for durable recovery.

On actions, reserve `preview` and `hash` for the caller. To support both paths, give the keyword-only `revision` and `action_id` parameters defaults and handle their absence explicitly.
