# Python API index

Generated from source comments by `npm run api:update`.

## agent_inside

### `Agent`

```python
Agent(model, *, tools=())
```

Bind a model to application tools. Plain functions are reads.

#### `handle`

```python
handle(self, request, *, thread_id=..., scope=None, output=None, serialize=None, serialize_proposal=None, **options)
```

Handle a Starlette POST containing a message and return JSON or a server-sent event stream.

#### `threads`

```python
threads(storage, *, version=None)
```

Store completed turns. Supply a version to checkpoint reads and journal actions.

#### `thread`

```python
thread(*, id=None, scope=None)
```

Start a conversation, or reopen one under its original owner scope.

#### `run_streamed`

```python
run_streamed(question: str, **options)
```

Yield progress events and a final run.completed event with the Result. Closing cancels unfinished work.

#### `run`

```python
run(question: str, *, prior=(), **options) -> Result
```

Run one turn without retaining history. Supply completed pairs as prior.

### `Interrupt`

```python
Interrupt(id: str, preview: dict, expires_at: int)
```

A decision identifier and the public change shown to the person approving it.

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
Result(text: str | None, finish_reason: str, usage: Usage, run_id: str = (lambda: str(uuid.uuid4()))(), error_code: str | None = None, retry_after_ms: int | None = None, output: object = None, proposal: dict | None = None, interrupt: Interrupt | None = None, trace: tuple = (), thread_id: str | None = None)
```

The outcome of one turn, including its finish reason, usage and any answer or proposal.

#### `status`

Group finish reasons for display, reporting proposals and pending approvals as interrupted.

### `Thread`

```python
Thread(agent, thread_id=None, *, scope=None)
```

Serialize turns in one conversation and retain completed question and answer pairs.

#### `run`

```python
run(question, **options) -> Result
```

Run a question with the conversation history and save the exchange on completion.

#### `resume`

```python
resume(*, interrupt_id, approved: bool, context=None, budget=None)
```

Approve or decline the exact pending action in this stored conversation. The host rechecks approval.

#### `recover`

```python
recover(run_id, **options)
```

Recover a checkpoint by run ID with its original journal. Recovery never grants approval.

#### `discard`

```python
discard(run_id, *, budget=None)
```

Return True when the matching checkpoint is cleared. A claimed write requires reconciliation.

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
tool(*, kind: ToolKind, enabled=True, title=None, preview=None, to_model_output=None, paginate=False)
```

Declare a tool role and access policy. Chat can quote an action's preview under the same access check.

## agent_inside.mcp

### `create_mcp_server`

```python
create_mcp_server(name, *, tools, allowed_hosts, allowed_origins=(), version='', max_calls_per_second=100, max_result_bytes=1024 * 1024, page_size=None, context=None, operation=None, tool_metadata=None, title=None, description=None, instructions=None, website_url=None, icons=None, on_list_resources=None, on_list_resource_templates=None, on_read_resource=None, on_list_prompts=None, on_get_prompt=None, on_completion=None)
```

Serve a tool sequence or request-scoped catalog at /mcp as a Streamable HTTP ASGI app.

## agent_inside.providers

### `openai_compatible`

```python
openai_compatible(*, base_url: str, api_key: str, model: str, reviewer: str | None = None, client=None)
```

Create a Chat Completions provider. Reviews use a separate request and default to the same model.
