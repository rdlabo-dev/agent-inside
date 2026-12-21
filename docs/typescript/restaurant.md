# How the restaurant app connects an assistant

A guest checks availability, asks about a different party size and changes
an existing booking. Keep the venue and the selected booking in your app.

## Try the integration locally

[Run the shared lookup](../README.md#compare-chat-and-mcp-offline).
In [the example](../../examples/typescript/tables.mjs), follow `tables` from
a direct call to `createAgent` and `createMcpServer`.
Both clients should offer 7 and 8 pm for four guests.

## A restaurant workflow

1. **Check availability.** In the [conversation guide](conversations.md#continue-a-thread),
   ask “For six?” on the same thread. Only 8 pm remains. Over
   [MCP](mcp.md#share-a-lookup), the client supplies `{"guests":6}`.
2. **Check access.** [Bind the caller’s venue](tools.md#offer-a-tool-only-when-it-is-available).
   Revoke membership. Verify the tool disappears and neither client can
   call it. Start a new conversation when access changes.
3. **Quote a change.** Select the guest’s existing booking for two.
   [Quote four](tools.md#ask-what-would-change) without saving.
   For MCP, expose a separate authorized read using the same pricing function.
4. **Save once.** [Confirm three guests](confirmation.md) on the
   [chat endpoint](http.md#share-one-agent). After a lost response,
   [check the original operation](confirmation.md) before offering another change.

Set [remaining tokens](usage.md) for each chat run. MCP clients supply their
own model. Account for changes once in the [booking service](../architecture.md#account-for-usage-across-requests).
