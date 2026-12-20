# How the restaurant app connects an assistant

A manager checks wine stock in chat, on a screen or through an MCP client.
Each path should return the same count for the same restaurant. Share the
lookup and let the [screen](screen.md) decide how to display it.

## Try the integration locally

Run `npm ci` and `npm run example:shared` in this repository.
The [chat and MCP example](../../examples/typescript/shared.mjs) uses one [inventory tool](../../examples/typescript/support/staff-tools.mjs)
for both entry points. Both clients return the count for the same SKU.

Run `node --test test/shared.test.mjs` to check the [screen handler](../../examples/typescript/screen.mjs),
access filtering and history projection with a scripted Workers binding.
For a live screen, [bind the authorized shop](screen.md#restrict-a-screen-to-the-current-shop).

## A restaurant workflow

A restaurant manager asks how many bottles were ordered, then corrects
the date. A valid date can still refer to the wrong day. Counting orders
also depends on which venue the manager can access and which records
count as orders.

1. **Authorize the request.** The restaurant app
   connects Workers AI, checks rate limits and computes the remaining tokens.
   The restaurant app verifies venue membership and decides which records can be read.
2. **Select and check a tool.** Agent Inside asks Jev about difficulty
   and candidate reads, routes the request and reviews the proposed call
   against the conversation. If review flags yesterday's date, the loop can
   request a correction before querying orders.
3. **Count from approved records.** The order tool
   applies the restaurant app's rules for quantities and prior order results.
   A previous answer alone cannot establish today's count.
4. **Deliver and account.** Core manages the model context, reports
   [usage](usage.md) and handles JSON or streaming delivery. The restaurant app
   owns encrypted transcript storage, the billing period and final UI.

For a selected booking, see [screen proposals](screen.md#custom-requests).

This example describes the code paths. The [Playground walkthrough](../README.md#try-the-playground)
shows a scripted correction and cannot predict live review accuracy.
