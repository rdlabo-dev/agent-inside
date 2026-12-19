# History and recent messages

Keep the guest's question and answer together in a [thread](conversations.md).
The next turn can resolve “For six?” using the earlier availability check.
Fetch a new quote when the current price matters.

Pass the current shop through `context` on every call. The provider sees
the conversation and public tool results. The host supplies private services
to tool handlers through their keyword-only `context` parameter. If a change
in membership alters the available tools, start a new conversation.

When your app already owns the transcript, pass completed pairs directly.

```python
result = await agent.run(
    "For six?", prior=[("A table for four tonight?", "7 or 8 pm")], context=shop,
)
```

Load pairs only for the authenticated owner. Explicit history is separate
from ID-based continuation. It does not create another stored conversation.
