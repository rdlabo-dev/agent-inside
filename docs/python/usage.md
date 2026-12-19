# Usage and cost

A single availability check can involve generation, review and a second
generation. Use `result.usage.calls` to inspect individual attempts and
`result.usage.total_tokens` and `result.usage.cost` for the whole run.
An unknown charge is `None`. Keep the trace on the server.

## Per-user allowances

Resolve the account from the signed-in user on each request. Keep its
billing period and identity stable during approval and recovery.

```python
account = await subscriptions.current(tenant.id, member.id)
result = await agent.run(message, context=shop, budget=account, limits={"max_steps": 3})
```

Stop if account lookup fails. Passing `None` disables the account limit.
The account supplies a policy and an atomic `update(change)` operation.
Follow the [reservation and settlement contract](../../runtime/README.md#reserve-and-settle-a-private-test-account).
A stored run also needs a stable nonempty `account.scope` string. This
identifies the budget separately from the conversation owner.

A turn can stop with `budget_exceeded`. The last in-flight response can
exceed a reservation and is charged in full. Reconcile missing charges
before allowing more work.
