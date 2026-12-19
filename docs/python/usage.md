# Usage and cost

## Per-user allowances

Compute the remaining tokens in your application for each run. Use a trusted
account balance and include concurrent requests in that calculation.

```python
remaining = max(0, user.token_limit - user.used_tokens)
result = await agent.run(question, limit_tokens=remaining)
used = result.usage.total_tokens
```

Omit `limit_tokens` for no per-run token limit. Zero skips inference.
A zero limit still allows an explicitly approved action to finish without inference.
The limit includes classification, generation and review. A response can
cross the threshold. Record its full usage, even on a `budget_exceeded` stop.
An unknown total is `None`. Reconcile it with the provider before reusing
capacity. A missing price is independent of a missing count.

For concurrent requests, reserve capacity atomically in your application
before starting each run. Record usage on failure and cancellation as well.
Provider exceptions, failed conversation saves and cancellations can carry observed `error.usage`.
When `timeout_ms` expires, Python wraps cancellation in `TimeoutError`. Check
`getattr(error.__cause__, "usage", None)` for charges observed before the timeout.
Keep billing periods and balances separate from conversation state.
Use provider quotas for hard spending limits.
