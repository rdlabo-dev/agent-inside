# Recover a task at a tool boundary

Before the first turn, opt into recovery with `agent = agent.threads(store, version="inventory-v1")`.
Open the [same stored conversation](store-recipes.md) after a lost response.
Use the same version and owner. Plain `agent.threads(store)` stores completed
turns only and supports structured output.

```python
async def resume(agent, owner, thread_id, run_id, shop):
    thread = agent.thread(id=thread_id, scope=owner)
    return await thread.recover(run_id, context=shop)
```

Start with `agent.thread(scope=owner)`. Keep the thread ID and pass a
unique server-generated `run_id` to `thread.run` before work begins. Recovery
restarts inference from the saved question and completed history. Matching reads reuse saved results after access checks. Store these results privately. A correction clears them. Supply current
access and the original budget again. A durable budget needs a stable
nonempty `budget.scope`. Recovery and discard require the same account
scope. Keep the account balance in trusted storage. A budget stop during
approval leaves the pending decision available. The thread saves a
correction before acknowledging it to the queue. Repeated inference can incur charges.
For actions, bind `journal(run_id)` on the locked row. A claim resumes through reconciliation. Never create
a new operation to bypass an uncertain outcome. Use [discard](confirmation.md#cancel-before-dispatch)
to stop a pending request. Checkpointed turns reject `output`. Use an unversioned thread for typed turns.
