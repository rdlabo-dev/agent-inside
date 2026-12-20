# Usage and cost

A single availability check can involve generation, review and a second
generation. Read `result.usage.calls` for individual attempts and
`result.usage.cost` for the total price. Keep the trace on the server.

## Per-user allowances

For a single request with no concurrent work, compute the remaining tokens
from the authenticated user's balance. Use your session’s `user` and the
`agent` from the [table lookup](README.md#ask-about-a-table).

```python
remaining = max(0, user.token_limit - user.used_tokens)
result = await agent.run("A table for four tonight?", limits={"token_budget": remaining})
used = result.usage.total_tokens
```

Omit `limits["token_budget"]` for no per-run token limit. Zero skips inference.
A zero limit still allows an explicitly approved action to finish without inference.
The limit includes classification, generation and review. A response can
cross the threshold. Record its full usage, even on a `budget_exceeded` stop.
An unknown total is `None`. Reconcile it with the provider before reusing
capacity. A missing price is independent of a missing count.

For concurrent requests, [reserve tokens atomically in your application](../architecture.md#account-for-usage-across-requests).
Pass a fresh allowance when a recovery can call the model again.
Use `limits={"max_output_tokens": 800}` to cap the output of each generation.
Custom providers should [report token counts with Metered](providers/README.md#implement-the-provider).

## Per-attempt usage records

Inspect `result.usage.calls` for each stage. A missing USD cost does not
mean the call was free. Keep unpriced calls separate from known zeros.

When streaming, the final event carries `result`. If the consumer closes
the iterator early, check `total_tokens` on the `run.completed` event
sent to `on_event`. Provider exceptions, failed conversation saves and
cancellations can carry observed `error.usage`. Count each attempt once.
