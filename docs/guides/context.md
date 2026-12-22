# Context

A guest asks “How many seats?” while viewing the West venue. The model needs the venue name. Your tool needs the authenticated guest's permissions.

| Field | What to pass | Visible to the model and reviewer? |
| --- | --- | --- |
| `context` | Services and permissions for the current caller | No, unless your tool returns them |
| `ephemeral` | Public facts for this turn, such as the selected venue | Yes |
| `instructions` | Trusted rules such as “Quote in JPY” | Yes |
| `prior` | Previous question and answer pairs for `agent.run` | Yes |

## TypeScript

```ts
await agent.run('How many seats?', { context, ephemeral: { venue: 'West' } })
```

## Python

```python
await agent.run("How many seats?", context=context, ephemeral={"venue": "West"})
```

## Conversation history

Use `prior` for app-managed history, for example `[["Dinner?", "How many guests?"]]`. Threads and [HTTP](http.md) manage their own history. Set `context`, `instructions` and `ephemeral` on the server when calling `handle`.

These fields are not saved as conversation history. Replies and proposed calls can repeat information the model saw.

## Limits

Screen data and prior conversation together must fit in 16 KiB. Serialized guidance, including instructions, is limited to 64 KiB. The entire model request, including tool definitions, must also fit in 64 KiB before attachments.
