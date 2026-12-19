# Usage and cost

A single availability check can involve generation, review and a second
generation. Use `result.usage.calls` to inspect individual attempts and
`result.usage.total_tokens` and `result.usage.cost` for the whole run.
An unknown charge is `None`. Keep the trace on the server.

## Per-user allowances

For one process, pass a fixed or monthly token allowance. Reuse the agent
and a stable account ID across threads. For example, the host can load
a monthly limit from its subscription service.

```python
plan = await subscriptions.current(tenant.id, member.id)
budget = {"account_id": member.billing_id, "monthly_tokens": plan.monthly_tokens}
result = await agent.run(message, context=shop, budget=budget)
```

Use `limit_tokens` instead of `monthly_tokens` for a balance without a reset.
Monthly balances roll over at midnight UTC on the first of each month.
The account ID stays the same for recovery and cancellation. Custom providers
must [report token counts with Metered](providers/README.md#implement-the-provider).
Missing counts block further reservations until the account is reconciled.
`used_tokens` sets a floor on settled spend. Each turn reserves up to
`max_turn_tokens` (default 12,000) or the remaining balance. This account
lives in memory and loses its balance on restart. Use an atomic store for
multiple workers, durable approvals or USD accounting.

## Use an application account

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
