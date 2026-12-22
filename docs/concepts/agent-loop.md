# Agent loop

For “What would four guests cost?”, the app supplies the current guest context. The model sees authorized tools and the public facts the app shares.

1. The model can answer, ask for missing information or propose a tool call.
2. The SDK validates arguments and asks for a review against the request and conversation. A rejected call can be corrected within the turn budget.
3. A read adds its public result to the evidence for the next step. A change pauses for [approval](approval.md).
4. The SDK returns the final reply or a stop reason. A completed turn alone cannot establish that a write succeeded.

With actions available, answers based on estimates or no tool evidence receive an additional review. Ordinary read-only answers skip that check. Use the [service receipt](recovery.md) for confirmation.

## Choose a conversation lifetime

| Goal | Entry point | What gets saved |
| --- | --- | --- |
| Ask once with read-only tools | `agent.run(question)` | No thread, even with storage configured |
| Reuse app history for a read | Pass authorized question and answer pairs as `prior` to `agent.run()` | Your app keeps the history |
| Keep talking | Reuse the same thread object and call `thread.run(question)` | Conversation in memory, or in the configured store |
| Serve chat over HTTP | `agent.handle(...)` | A conversation when storage is configured |
| Propose an [edited form](approval.md) | Submit the action name and inputs without a model | A new thread for the proposal |

An agent with change tools requires storage and a contract version. Even a question sent through its `agent.run()` starts a new thread so approval and recovery can survive a restart.

For requests that may reach different instances, use shared storage scoped to the authenticated owner and resource. Recreate the authorized tools and context on each request. A thread ID alone grants no access. With HTTP, send the returned `threadId` with the next question. In TypeScript, reopen with `agent.thread({ id })`. In Python, use `agent.thread(id=id)`.

A thread resumes at a saved boundary. Recent dialogue and pending decisions can survive a restart. An in-flight model call cannot resume midway. The [NestJS and PostgreSQL example](../../examples/typescript/serverless-nestjs/README.md#continue-on-another-instance) runs follow-ups on separate processes without sticky sessions.

A turn allows up to five generation requests. Generation and review share the token budget. See [paging and conversation limits](../../BUILD.md#paging-and-conversation-limits). MCP clients run their own loop.

[Developer guide](../README.md)
