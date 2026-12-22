# Python API

## `agent_inside`

### `Agent`

Create a chat agent with a model, or supply actions, storage and a version for model-free proposals.

```python
Agent(model=None, *, reviewer=None, tools=(), storage=None, version=None)
```

### `agent.run`

Run one turn with optional prior question and answer pairs. Pass trusted application state in context.

Without a model, pass a dictionary with `name` and `args` in place of the question to propose an action.

```python
await agent.run(question, *, context=None, prior=None, **options)
```

### `agent.handle`

Serve an ASGI chat request using context from the host.

```python
await agent.handle(scope, receive, send, *, context=None, token_budget=None, instructions=None, ephemeral=None)
```

### `agent.thread`

Start a conversation or open a saved thread by ID. Without a model, an existing ID is required.

```python
agent.thread(*, id=None)
```

### `Interrupt`

Show the preview to the person deciding whether to approve the change.

```python
Interrupt(preview: dict, expires_at: int)
```

### `Result`

Inspect finish_reason before using output. Restore the thread if the outcome is unknown.

```python
Result(finish_reason: str, text: str | None = None, thread_id: str | None = None, interrupt: Interrupt | None = None, action_id: str | None = None, action_status: str | None = None, total_tokens: int | None = None, output: object = None)
```

### `tool`

Wrap a read or declare an approval-only action with a preview.

```python
tool(*, enabled=None, preview=None, preview_in_chat=None, reconcile=None)
```

## Threads

Use the object returned by `agent.thread()`. Chat supports `run`. Actions support `resume` and `restore`.

### `thread.run`

Continue the conversation with the current caller’s context.

```python
await thread.run(question, *, context=None, **options)
```

### `thread.resume`

Apply a human decision to the pending action identified by action_id.

```python
await thread.resume(*, action_id, approved, context=None)
```

### `thread.restore`

Recover a saved action and reconcile an uncertain outcome before retrying.

```python
await thread.restore(*, context=None)
```

## Keyword options for `agent.run` and `thread.run`

```python
token_budget: int | None
on_progress: Callable[[str], None] | None
output: type | None
files: Sequence[tuple[str, bytes]]
instructions: str | None
ephemeral: dict | None
```

## `agent_inside.mcp`

### `create_mcp_server`

Expose enabled tools to allowed hosts. Supply storage and human approval for actions.

```python
create_mcp_server(name, *, version, tools, allowed_hosts, context=None, auth=None, token_verifier=None, storage=None, approve=None)
```

### `register_tools`

Install the tool handlers on a host's server before connecting a transport.

```python
register_tools(server: Server, *, tools, context=None, storage=None, approve=None)
```

## `agent_inside.providers`

### `chat`

Adapt an async chat completion function for the selected model.

```python
chat(create, *, model)
```

### `decision`

Review text proposals with an OpenAI-compatible Decisions resource.

```python
decision(resource, *, model)
```

### `create_openai`

Bind a caller-owned OpenAI-compatible client without requiring Decisions support for chat.

Call the returned factory with a model ID for chat or use `factory.decision_model(model)` for reviews.

```python
create_openai(client)
```

### `create_google`

Bind an async Google Gen AI client. The caller owns its lifetime.

Call the returned factory with a model ID for chat or use `factory.decision_model(model)` for reviews.

```python
create_google(client)
```
