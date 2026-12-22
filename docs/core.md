# Core

## Tool

A read tool is callable. An action requires a preview and a human decision. Use `preview` to keep the preview with the host, or `previewInChat` (Python `preview_in_chat`) to let the model request an estimate.

| TypeScript | Python |
| --- | --- |
| `await tables({ guests: 4 })` | `tables(4)` |
| `const tools = { tables }` | `tools = [tables]` |

[Define a tool in TypeScript](typescript/README.md) · [Define a tool in Python](python/README.md) · [Context and permissions](guides/context.md)

## Agent

| Operation | TypeScript | Python |
| --- | --- | --- |
| Create | `createAgent({ model, tools })` | `Agent(model, tools=tools)` |
| Ask once | `await agent.run(question)` | `await agent.run(question)` |
| Check the result | `result.finishReason` | `result.finish_reason` |

A read-only `run` creates no thread, even with storage. Pass authorized question and answer pairs as `prior` to reuse app history. Check for `completed` before using the answer.

Actions require storage and a contract version. Each `agent.run` then starts a thread, even for a question. To propose a change from a form without a model, pass the action name and arguments as shown in [TypeScript](typescript/drafts.md) or [Python](python/drafts.md).

## Thread

| Operation | TypeScript | Python |
| --- | --- | --- |
| Start a conversation | `agent.thread()` | `agent.thread()` |
| Continue | `await thread.run(question)` | `await thread.run(question)` |
| Reopen | `agent.thread({ id })` | `agent.thread(id=id)` |
| Respond to an offer | `await thread.resume({ actionId, approved })` | `await thread.resume(action_id=action_id, approved=approved)` |
| Recover | `await thread.restore()` | `await thread.restore()` |

Reuse a thread for follow-ups. It lives in memory unless you configure storage. A model-free agent can reopen an existing thread by ID. Bind [approval](concepts/approval.md) to the displayed offer and [restore](concepts/recovery.md) an uncertain outcome before retrying.

Across [multiple instances](../examples/typescript/serverless-nestjs/README.md#continue-on-another-instance), share storage scoped to the authenticated owner and resource. Recreate authorized tools and context on each request. A saved thread can resume at a decision boundary, never midway through a model call.

[HTTP conversations](guides/http.md) · [Paging and conversation limits](../BUILD.md#paging-and-conversation-limits)

## MCP Server

Expose enabled tools with `createMcpServer` in [TypeScript](typescript/README.md#mcp-server) or `create_mcp_server` in [Python](python/README.md#mcp-server). The client supplies the calls. The server needs no chat model.

For private tools, authenticate the caller and pass fresh context. For actions, supply storage and a host approval callback. See [TypeScript MCP](typescript/mcp.md) or [Python MCP](python/mcp.md).

## API Reference

[TypeScript core](api/@agent-inside.core.md) · [TypeScript MCP](api/@agent-inside.mcp.md) · [Python](api/python.md)
