# Python API index

Generated from source comments by `npm run api:update`.

## agent_inside

### `Agent`

```python
Agent(model, *, tools=(), storage=None, version=None)
```

Bind a model to application tools. Supply storage for history and a version for approvals.

#### `handle`

```python
handle(self, request, *, thread_id: str | None | Literal[False] = None, session: dict | None = None, output=None, serialize=None, serialize_proposal=None, **options)
```

Pass a mutable session per chat, or use thread_id to manage history manually (False skips it).

#### `thread`

```python
thread(*, id=None)
```

Bind a new or authorized existing ID. Storage is accessed only on use.

#### `run_streamed`

```python
run_streamed(question: str, **options)
```

Yield progress events and a final run.completed event with the Result. Closing cancels unfinished work.

#### `run`

```python
run(question: str, *, thread_id: str | None = None, prior=(), **options) -> Result
```

Continue an authorized thread by ID. Without one, only versioned agents start a thread.

#### `pending`

```python
pending(*, thread_id: str, context=None)
```

Inspect an authorized thread's live approval without dispatch.

#### `resume`

```python
resume(*, thread_id: str, interrupt_id, approved: bool, context=None, limits=None)
```

Apply an explicit decision to an authorized thread.

### `Interrupt`

```python
Interrupt(id: str, preview: dict, expires_at: int)
```

A decision identifier and the public change shown to the person approving it.

#### `to_dict`

```python
to_dict()
```

Return the same public preview as HTTP meta.interrupt.

### `Metered`

```python
Metered(value: object, tokens: int | None, charge: dict | None = None)
```

Wrap a provider response or failure with its token count and optional charge details.

### `ProviderFailure`

```python
ProviderFailure(reason: str | None = None, retry_after_ms: int | None = None, replay_safe: bool = False, status: int | None = None, code: str | None = None)
```

Report a failed provider call. Set replay_safe only when the generation can safely be retried.

### `Result`

```python
Result(text: str | None, finish_reason: Literal['completed', 'interrupted', 'max_steps', 'budget_exceeded', 'cancelled', 'error'], usage: Usage, run_id: str = (lambda: str(uuid.uuid4()))(), error_code: str | None = None, retry_after_ms: int | None = None, output: object = None, proposal: dict | None = None, interrupt: Interrupt | None = None, trace: tuple = (), thread_id: str | None = None, action_status: Literal['completed', 'declined', 'not_executed'] | None = None, _runtime_reason: str | None = None)
```

The outcome of one turn, including its finish reason, usage and any answer or proposal.

### `Thread`

```python
Thread(agent, thread_id=None)
```

Serialize turns in one conversation and retain completed question and answer pairs.

#### `run`

```python
run(question, **options) -> Result
```

Run a question with the conversation history and save the exchange on completion.

#### `pending`

```python
pending(*, context=None)
```

Read the live Interrupt, a claimed operation marker or None without dispatching a turn.

#### `resume`

```python
resume(*, interrupt_id, approved: bool, context=None, limits=None)
```

Approve or decline the exact pending action in this stored conversation. The host rechecks approval.

#### `run_streamed`

```python
run_streamed(question, **options)
```

Yield progress for this turn and save the conversation before yielding the final Result event.

### `ToolKind`

Choose a read, an approved write, or a draft returned without execution.

### `Usage`

```python
Usage(input_tokens: int | None, output_tokens: int | None, total_tokens: int | None, cost: float | None, calls: tuple = ())
```

Token counts and cost in USD for a turn, with per-call details. Unknown totals are None.

### `tool`

```python
tool(*, kind: ToolKind | None = None, enabled=_UNSET, title=None, preview=None, preview_in_chat=None, reconcile=None, to_model_output=None, paginate=False)
```

Infer an action from preview, otherwise a read. Declare other writes with ToolKind.ACTION. Set preview_in_chat=quote to offer quotes under the same access check.

Chat allows omitted enabled. MCP requires an explicit boolean or predicate. None is invalid.

## agent_inside.mcp

### `create_mcp_server`

```python
create_mcp_server(name, *, tools, allowed_hosts, allowed_origins=(), version='', max_calls_per_second=None, max_result_bytes=1024 * 1024, page_size=None, context=None, operation=None, consume_approval=None, tool_metadata=None, **sdk_options)
```

Serve authorized tools at /mcp. Pass server info and non-tool callbacks directly to the MCP SDK's Server.

## agent_inside.providers

### `chat`

```python
chat(create, *, model: str, reviewer: str | None = None)
```

Bind an async Chat Completions function. Reviews default to the same model.
