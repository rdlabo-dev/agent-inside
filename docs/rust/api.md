# Rust Agent API

Use `Agent::new(model, tools)` to bind a synchronous model callback and
an iterable of [read tools](tools.md). The callback may mutate its own
state. It receives the original question and a request for generation or
review, as described in [model callbacks](providers/README.md).

The [inventory application](../../sdk/rust/examples/inventory.rs) uses
this sequence inside a function returning `Result<(), &'static str>`.

```rust
let mut agent = Agent::new(scripted_model, [stock]);
let before = agent.run(QUESTION)?;
```

`run` borrows the agent mutably and returns the final text. It uses the
shared runtime step limit. Tool definitions and replies pass directly as
Rust values without encoding each receipt as a JSON string.

Handle errors before displaying a result. For example, `"access changed"`
means the run lost permission and `"max_steps"` means it exhausted its
budget. Callback errors propagate to the caller. Error strings may change
while the binding is experimental.

See the [Rust reference](reference.md) and [TypeScript Agent API](../typescript/api.md).
