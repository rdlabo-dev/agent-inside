# Examples

[Try the Playground](../README.md#try-the-playground) to inspect tool calls
without a setup. To send requests through the installed SDK, use the examples below.

## Run locally

Run these commands from the repository root with the [SDK installed](README.md#ask-about-a-table).
The examples use local data and need no API key. Install the [MCP extra](mcp.md)
for the shared lookup and `starlette httpx2` for the HTTP example.

| Try | Command | Expected result |
| --- | --- | --- |
| [Share a read between chat and MCP](../../examples/python/shared.py) | `python -I examples/python/shared.py` | Both report `7 pm or 8 pm`. |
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
To inspect a correction, [observe a run](api.md#agentrun_streamed).
