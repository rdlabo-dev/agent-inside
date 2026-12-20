# Examples

[Try the Playground](../README.md#try-the-playground) without installation.
To run the same lookup through both clients on your machine,
[compare chat and MCP offline](../README.md#compare-chat-and-mcp-offline).

## Run locally

Run `npm ci` once at the repository root with Node.js 22.19+.
These examples use local data and need no API key.

| Try | Command | Expected result |
| --- | --- | --- |
| [Find tables in chat and MCP](../../examples/typescript/tables.mjs) | `node examples/typescript/tables.mjs` | Both report `7 pm or 8 pm`. |
| [Check staff inventory access](../../examples/typescript/shared.mjs) | `npm run example:shared` | Both report `red: 12 bottles`. |
| [Call an MCP server without a model](../../examples/typescript/mcp.mjs) | `npm run example:mcp` | `Red bottles: 12` |
| [Check a count from an old transcript](../../examples/typescript/history.mjs) | `node examples/typescript/history.mjs` | A fresh lookup returns 12, even though the prior answer said 11. |
| [Restore a conversation](../../examples/typescript/resume.mjs) | `node examples/typescript/resume.mjs` | `Four seats.` followed by `Yes, four.` |

## Inspect a booking change

[Run the booking demo](../README.md#run-the-booking-demo-offline).
The [SQLite example](../../examples/typescript/approval.mjs) quotes four
over MCP and asks for approval in chat for three. It reopens the database
and retries the same decision. Check that only one receipt exists.

## Use it in your app

Follow the [restaurant integration](restaurant.md) from chat to screen and
MCP. For an HTTP server, see [NestJS](../../examples/typescript/serverless-nestjs/README.md#inventory-demo)
or [Hono on Workers](providers/cloudflare.md#use-the-handler-with-hono).
To inspect a correction, [observe a run](api.md#observing-a-run).
