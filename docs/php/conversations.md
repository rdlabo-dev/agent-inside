# PHP conversations

Each `$agent->run($question)` starts a fresh synchronous turn. Asking
“How many now?” after a stock lookup gives the model no prior SKU.
Ask which item the user means or use an unambiguous selection the app
has already confirmed. Run a fresh lookup to get the current count.

## Keep operation state across requests

If a booking update pauses, store the original question and journal under
the authenticated tenant, user and operation. On the next HTTP request,
resolve the current user again and load only their operation. Recreate the
agent with the current permissions. Follow the [confirmation steps](confirmation.md)
to resume or reconcile that write.

The journal records an operation. It supplies no general conversation
history. Keep chat history in the application or use
[TypeScript conversations](../typescript/conversations.md) for managed threads.
