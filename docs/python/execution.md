# Recover a task at a tool boundary

Open the [same stored conversation](store-recipes.md) after a lost response.

```python
async def resume(agent, owner, thread_id, run_id, shop):
    thread = agent.thread(id=thread_id, scope=owner)
    return await thread.recover(run_id, context=shop)
```

Start with `agent.thread(scope=owner)`. Keep the thread ID and pass a
unique server-generated `run_id` to `thread.run` before work begins. Recovery
restarts a read from its saved question and completed history. Supply current
access and the original budget again. A durable budget needs a stable
nonempty `budget.scope`. Recovery and discard require the same account
scope. Keep the account balance in trusted storage. A budget stop during
approval leaves the pending decision available. The thread saves a
correction before acknowledging it to the queue. Repeated inference can incur charges.
For actions, bind `journal(run_id)` on the locked row. A claim resumes through reconciliation. Never create
a new operation to bypass an uncertain outcome. Use [discard](confirmation.md#cancel-before-dispatch)
to stop a pending request. Checkpointed turns reject `output`. Use a
local thread for typed turns.
