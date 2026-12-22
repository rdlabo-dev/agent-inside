# Tools

A tool gives an existing operation a description and a contract for its inputs and outputs. The caller determines how the inputs arrive.

| Caller | Who supplies the arguments? |
| --- | --- |
| Application | Your code calls a read tool directly. |
| Chat | The model proposes arguments from the conversation. |
| MCP | A client sends a tool call to the server. |

Sharing a definition lets a change to the operation reach all three callers. Each caller still has its own [permissions](../guides/context.md).

## Reads and actions

A read returns information. An action proposes a change for [approval](approval.md). An action can expose its preview as a read in chat, so a quote and a confirmed change use the same pricing rules.

See [Tool](../core.md#tool) for the calling conventions.
