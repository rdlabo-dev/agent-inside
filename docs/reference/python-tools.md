# Tool API reference (Python)

## Tool definition

### Identify a tool with `id`

For example, `booking.get` identifies the same operation across requests. The ID is optional for a lookup and required for a tool that asks for approval. The function name gives the model and MCP client the name to call.

### Explain when to call the tool in its docstring

Include “by ID” to help models and MCP clients distinguish a booking lookup from an availability search. Specify the currency or unit for prices.

### Check access with `enabled` and `context`

The SDK passes your app’s `context` to `enabled` before running the lookup. If the check returns `False`, the call raises `PermissionError`. Declare `context` after `*` to keep it separate from model arguments. Derive permissions from the authenticated request and recheck access in your service.

Omit `enabled` to allow direct calls and chat by default. Agent Inside requires an explicit access rule before exposing a tool to external MCP clients. Without one, server creation fails even for a read.

| `enabled` | Direct read | Chat | MCP |
| --- | --- | --- | --- |
| Omitted | Allowed | Available | Registration fails |
| `True` | Allowed | Available | Available |
| `False` | Denied | Hidden | Hidden |
| Predicate | Allowed if true | Visible if true | Visible if true |

Use `enabled=True` for public data. For private data, keep the permission check even when the app hides the corresponding button.

### Define inputs with parameter annotations

The SDK checks arguments against the annotated types before running your function. The model sees `booking_id` as a required string. That helps it put “B42” in the right field when proposing a call.

### Define the public result with a return annotation

For a read, the tool description includes the return schema. The SDK omits generic schemas such as `Any` that add no constraints or descriptions. Seeing `guests` and `total` helps the model choose this tool for a headcount or price question. Include only fields the caller may see.

For an action, the model sees the description and input schema. The SDK keeps the return schema out of the model request and uses it to validate the result after the function runs.

### Run the operation in the function body

Your app’s `find_booking` must look up the ID within the guest’s authorized bookings. A synchronous read returns a value directly. Use `await` for an asynchronous read.

### Function name, `id` and `action_id`

| Identifier | Example | Purpose |
| --- | --- | --- |
| Function name | `update_booking` | The name a model or MCP client calls. |
| `id` | `"booking.update"` | Stable tool identifier. Required for actions and optional for reads. |
| `action_id` | `result.action_id` | Identifies one operation. For decisions, use the ID the user reviewed. |

Keep the name and ID unchanged when resuming a conversation. Agents and MCP servers reject duplicate IDs, including those assigned to lookups.

## Options and calls

### `@tool()` options and function annotations

| Definition | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `id` | string | Actions | None | Stable identifier, unique within a registry. |
| Docstring | str | Chat and MCP | None | Explain when to call the tool. |
| `enabled` | Boolean or predicate | MCP | [Depends on caller](#check-access-with-enabled-and-context) | Check the current caller’s context. |
| Parameter annotations | Python types | Inputs | — | Validate arguments. Use parameter defaults for optional values. |
| Return annotation | Python type | Yes | — | Validate the public result. |
| `preview` | Function | Actions | No approval step | Compute the [proposal](../python/approval.md#ask-for-approval-before-running-a-tool) without writing. |

Pass `id`, `enabled` and `preview` to the decorator. The function’s docstring and annotations supply the description and schemas. Use `inputs` to inspect the input model. See the [Python reference](../reference/python.md#tool).

### Arguments to `preview` and the tool function

The preview receives the named inputs and `context`. Declare injected `context`, `revision` and `action_id` as keyword-only parameters when used. Declare both `revision` and `action_id` or omit both. Approved writes receive the pair. Immediate agent and MCP writes receive only `action_id` when declared. Direct immediate calls receive neither. An ID alone does not prove approval. The SDK checks at runtime whether required approval parameters rule out immediate execution.

### Direct call options

Pass action controls by keyword. Enable DEBUG on the `agent_inside.tools` logger to trace direct reads and actions. Async handlers use Python task cancellation.

| Argument | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `context` | App-defined | If needed | None | Current permissions and services. |
| `storage` | [Thread storage](../python/storage.md) | Proposal, decision and restore | None | Scope to the caller and resource. |
| `version` | string | No | Tool’s `id` | Contract version for stored actions. |
| `preview` | Boolean | No | `True` | Request approval on a new proposal. |
| `approval_timeout_ms` | Integer | No | 900000 | Positive lifetime in milliseconds per proposal. |
| `action_id` | string | Decision | — | Identify the pending proposal. |
| `action` | string | Decision | — | `approve` or `reject`. |

### Direct call arguments and return values

Always await actions. Type checkers verify the storage and decision options and infer the return type from `preview`. The SDK checks the action’s business inputs and required context at runtime. Use the current authenticated `context` and the same scoped `storage` for a saved proposal, decision and restore.

#### Look up a booking

`get_booking("B42", context=context, storage=storage)` returns the validated booking. Reads accept `context` when declared and keep the original sync or async calling convention. A direct read ignores optional `storage` unless your function declares it as an input. Omit unused `storage` to let type checkers verify the original arguments and required `context`. Python’s `ParamSpec` cannot add a keyword-only argument to an arbitrary signature. With extra `storage=`, the SDK still validates inputs and requires any declared mandatory `context` at runtime.

#### Request approval

`await update_booking(4, context=context, storage=storage)` returns a [Result](python-agent.md#result). Display the proposal when the status is `pending`. Submit JSON arguments. Validators can produce Pydantic models, dates, datetimes and finite decimals.

#### Approve or reject

`await update_booking(action_id=action_id, action="approve", context=context, storage=storage)` returns a [Result](python-agent.md#result). Omit the original arguments. Use `"reject"` to decline. A new `pending` result requires another decision. Only `executed` confirms a write.

#### Restore

`await update_booking.restore(thread_id, context=context, storage=storage)` takes the thread ID as its first argument. It returns the saved result or `None` when there is no current operation.

#### Execute immediately

The `preview` callback computes the proposal. Only trusted host code may pass `preview=False` to skip approval when the app authorizes immediate execution. Give `revision` and `action_id` defaults and handle their absence. Omit `version` and `approval_timeout_ms`. The call returns validated output. If the handler raises `VersionConflictError`, catch it in the app. Use [approval with storage](../python/approval.md) for durable recovery.

### Schemas

For records, a [TypedDict](../../test/tools.py) can expose available times and prices while excluding private notes.

The SDK preserves Pydantic `Annotated` constraints, validators and serializers. Direct Python calls use parameter names and return validated Python values. Agent and MCP callers use the schema’s input aliases and receive serialized results. Keep validators and default factories free of side effects because the SDK can repeat validation when processing approval.

Use one unique, nonblank string per input alias. For example, `quantity: Annotated[int, Field(validation_alias="units")]` accepts `quantity=2` in Python and `{"units": 2}` over MCP. Approval stores the original JSON and validates it again when approving the proposal. Alias paths and choices are unsupported.

Nested Pydantic input models reject unexpected keys by default. For example, a misspelled guest count cannot silently select the default party size. The SDK respects an explicit `extra` setting on the nested model. Output filtering is independent of this input check.

Inside `OnErrorOmit` or a fallback that supplies a default on validation errors, the SDK preserves the model's own extra-field policy. An added validation error could silently remove a valid booking from a list. Avoid omitting invalid entries when replacing a whole list. MCP with `request_input` still checks the advertised schema before asking for input and can reject a request with extra fields.

For exact amounts, send a decimal string to a `Decimal` parameter. The SDK rejects numeric inputs that round differently when converted from JSON, including arguments supplied by an MCP client or a custom model.

Keep the caller's `context` keyword-only. The SDK supplies it separately from model arguments.
