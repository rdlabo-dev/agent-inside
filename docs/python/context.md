# History and recent messages

Use a [thread](conversations.md) for follow-ups. If your app owns the
transcript, supply the completed exchanges for this request.

## Application-owned history

Use the `agent` from the [first conversation](README.md#ask-about-a-table).
Replace the thread and question loop with this call. In your app, load
the authenticated owner’s public question and answer pairs in question order.

```python
result = await agent.run(
    "For six?", prior=[("A table for four tonight?", "7 or 8 pm")],
)
print(result.finish_reason, result.text)
```

Expect only 8 pm. The earlier question tells the agent that “For six?”
still refers to tonight. This direct run leaves storage to your app.

Pass current permissions and private services in `context` on each call.
Treat client-supplied text as untrusted dialogue. A transcript cannot
restore an approval, prove a price or grant access. If part of the
conversation is missing, ask for clarification before acting.

## Longer conversations

The runtime selects complete question and answer pairs within 16 KiB.
Keep the original transcript in your app for display. If a guest asks
why yesterday’s quote was different, retrieve both dated records from
the booking service. A short history can omit the earlier exchange.

## Limits between steps

Live tool results have a separate 16 KiB budget. Newer results take
priority. Set [`max_tool_output_bytes`](invocation.md#set-limits-for-one-run)
to change it. Ask the tool for an aggregate if you need a total from
omitted rows. See [how the runtime selects context](../../runtime/README.md#context-and-corrections).

## Check a fresh lookup

Change the availability service so that six guests can also book 7 pm.
Repeat the same call with the original `prior`. Check that the tool
receives six guests and the reply now offers both times.
