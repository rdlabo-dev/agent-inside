# Examples

[Try the Playground](../README.md#try-the-playground) without installation.
To run the same lookup through both clients on your machine,
[compare chat and MCP offline](../README.md#compare-chat-and-mcp-offline).

## Run locally

From the repository root, [install the SDK with MCP](../README.md#compare-chat-and-mcp-offline).
The examples use local data and need no API key. The HTTP example uses `starlette` and `httpx2`.

| Try | Command | Expected result |
| --- | --- | --- |
| [Find tables in chat and MCP](../../examples/python/shared.py) | `python -I examples/python/shared.py` | Both report `7 pm or 8 pm`. |
| [Restore a conversation](../../examples/python/thread.py) | `python -I examples/python/thread.py` | `Four seats.` followed by `Yes, four.` |
| [Compare JSON and SSE](../../examples/python/screen.py) | `python -I examples/python/screen.py` | Both return a card with 12 red bottles. |

## Inspect a booking change

[Run the booking demo](../README.md#run-the-booking-demo-offline).
The [SQLite example](../../examples/python/recovery.py) quotes four in chat
and asks for approval for three. It simulates a lost response after saving.
After restart, a different request with the same operation ID fails. The
original request recovers its receipt without inference. Replaying approval
leaves one change in the database.

## Use it in your app

Follow the [restaurant integration](restaurant.md) from chat to MCP.
For a web app, [handle messages and decisions with Starlette](http.md).
To inspect a correction, [observe a run](api.md#observing-a-run).
