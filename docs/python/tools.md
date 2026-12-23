# Tool · Python

## @tool()

The function name becomes the tool name for chat and MCP.

| Property | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `id` | string | Actions | None | Stable identifier, unique within a registry. |
| `enabled` | Boolean or predicate | MCP | [By caller](#context-and-permissions) | Check the current caller’s context. |
| `preview` | Function | Actions | Read only | Compute the [offer](approval.md#define-an-action) without writing. |
| `Docstring` | str | Chat and MCP | None | Explain when to call the tool. |
| `Parameter annotations` | Python types | Inputs | — | Validate arguments. Use parameter defaults for optional values. |
| `Return annotation` | Python type | Yes | — | Validate the public result. |

Pass the first three settings to the decorator. Use `inputs` to inspect the input model. The preview receives the named inputs and `context`. The function body performs the operation. Declare injected `context`, `revision` and `action_id` as keyword-only parameters when used.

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

## Direct calls

Reads accept `context` when declared. The remaining controls apply to actions.

Pass the function’s arguments and use keywords for the controls below. For a decision, omit the original arguments. For recovery, pass the thread ID to the action’s `restore` method. Calls that request approval return a [Result](agent.md#result). Restore can also return `None`.

| Property | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `context` | App-defined | If needed | None | Current permissions and services. |
| `storage` | [Thread storage](approval.md#thread-storage) | Proposal, decision and restore | None | Scope to the caller and resource. |
| `version` | string | No | Tool’s `id` | Contract version for stored actions. |
| `preview` | Boolean | No | `True` | Request approval on a new proposal. |
| `approval_timeout_ms` | Integer | No | 900000 | Positive lifetime in milliseconds per offer. |
| `action_id` | string | Decision | — | Identify the pending offer. |
| `action` | string | Decision | — | `approve` or `reject`. |
| `thread_id` | string | Restore | — | Thread to reopen. |

## Actions

Actions request approval by default. Pass scoped `storage` to the function or agent. Only set `preview=False` in trusted host code when the app authorizes immediate execution.

For estimates, register a read that returns the price. Each agent or MCP server rejects duplicate IDs, including IDs on reads. See the [action definition](approval.md#define-an-action) and [Python reference](../reference/python.md#tool).

Always await actions. Direct reads keep the original function’s sync or async calling convention.

To allow immediate execution, give the keyword-only `revision` and `action_id` parameters defaults and handle their absence.

## Request approval

[Submit a form without a model](approval.md#request-approval-from-a-form) or [use chat](approval.md#request-approval-from-chat). Both use the same [confirmation and recovery flow](approval.md#confirm-or-decline).

Submit JSON arguments. Validators can produce Pydantic models, dates, datetimes and finite decimals. Keep validators deterministic. Approval reconstructs the values from saved arguments and checks the offer again.

Enable DEBUG on the `agent_inside.tools` logger to trace direct reads and actions. Async handlers use Python task cancellation.

### Version conflicts

If the revision changed and nothing was written, return `{"status":"version_conflict"}`. The caller receives `{"status":"not_executed"}`. Get a fresh preview and ask again.

Immediate calls return validated output or `{"status":"not_executed"}`. Omit the version and timeout. They supply no approved revision or action ID. Use [thread approval](approval.md) for durable recovery.
