# How the restaurant app connects an assistant

A guest checking availability should see the same times in chat and through
an external assistant. Keep the lookup in the booking service. Register it
once for [chat](README.md) and [MCP](mcp.md). Check the venue and membership
for each request.

Run `python -I examples/python/shared.py` with the MCP extra installed.
The [in-process client](../../examples/python/shared.py) checks the available
times without contacting a provider.

A lookup does not reserve a table. When a guest wants to change an existing
booking, [show the new price](tools.md#preview-a-change), then
[confirm the exact change](confirmation.md). If the connection drops after
saving, [check the receipt](execution.md) before offering another attempt.
