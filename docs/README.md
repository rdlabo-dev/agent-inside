# Developer guide

[Try the Playground](#try-the-playground) · [Compare chat and MCP](#compare-chat-and-mcp-offline) · [Run the booking demo](#run-the-booking-demo-offline)

Upgrading from 0.2.0? [Check stored conversations, pending approvals and SDK changes](../CHANGELOG.md#030).

Choose a task and follow the column for your SDK.

## Start with a lookup

| Task | TypeScript | Python |
| --- | --- | --- |
| Ask for a table for four, then “For six?” | [First conversation](typescript/README.md) | [First conversation](python/README.md) |
| Connect an existing model | [Providers](typescript/providers/README.md) | [Providers](python/providers/README.md) |
| Wrap an existing function | [Define a tool](typescript/tools.md#look-up-tables) | [Define a tool](python/tools.md#look-up-tables) |
| Limit access to the caller’s venue | [Check membership](typescript/tools.md#offer-a-tool-only-when-it-is-available) | [Check membership](python/tools.md#offer-a-tool-only-when-it-is-available) |
| Offer the same tool to external assistants | [Serve over MCP](typescript/mcp.md) | [Serve over MCP](python/mcp.md) |

## Integrate with your app

| Task | TypeScript | Python |
| --- | --- | --- |
| Serve chat on one endpoint | [Fetch handler](typescript/http.md) | [Starlette handler](python/http.md) |
| Continue a chat across requests | [Save the thread](typescript/conversations.md#persist-a-conversation) | [Save the thread](python/conversations.md#persist-a-conversation) |
| Use a transcript you already store | [Supply history](typescript/context.md) | [Supply history](python/context.md) |
| Return validated data | [Typed answers](typescript/structured.md) | [Typed answers](python/structured.md) |
| Let the user review a suggested edit | [Screen controls](typescript/screen.md) | [Screen controls](python/screen.md) |
| Set a deadline or limit model steps | [Run options](typescript/invocation.md#set-limits-for-one-run) | [Run options](python/invocation.md#set-limits-for-one-run) |
| Account for model calls per user | [Token budgets](typescript/usage.md#per-user-allowances) | [Token budgets](python/usage.md#per-user-allowances) |

## Approve and recover a change

| Task | TypeScript | Python |
| --- | --- | --- |
| Get a price for four without saving | [Preview a change](typescript/tools.md#ask-what-would-change) | [Preview a change](python/tools.md#preview-a-change) |
| Keep concurrent changes from overwriting each other | [Storage](typescript/store-recipes.md) | [Storage and journal](python/store-recipes.md) |
| Approve or decline a change to three guests | [Confirm a change](typescript/confirmation.md) | [Confirm a change](python/confirmation.md) |
| Accept decisions on the chat endpoint | [Handle decisions](typescript/http.md#share-one-agent) | [Handle decisions](python/http.md#confirm-a-change) |
| Check the outcome after a disconnect | [Check a receipt](typescript/confirmation.md#reconcile-an-uncertain-write) | [Check a receipt](python/confirmation.md#resume-the-operation) |

## Examples and reference

| Task | TypeScript | Python |
| --- | --- | --- |
| Run local examples | [Examples](typescript/examples.md#run-locally) | [Examples](python/examples.md#run-locally) |
| Trace an integration from the app to MCP | [Restaurant app](typescript/restaurant.md) | [Restaurant app](python/restaurant.md) |
| Choose an agent or thread method | [Agent API](typescript/api.md) | [Agent API](python/api.md) |
| Check exact signatures | [Generated reference](typescript/reference.md) | [Generated reference](python/reference.md) |

[How a turn works](architecture.md#the-turn-loop) · [Tool contract](tool-contract.md) · [SDK differences](sdk-differences.md) · [Platform-specific guides](sdk-differences.md#platform-specific-guides)

## Try the Playground

[Open the Playground](https://docs.rdlabo.dev/projects/agent-inside/playground/).
Choose **TypeScript** or **Python** and **Mock model**. Changing languages starts a new thread.

| Demo | Try | Check |
| --- | --- | --- |
| Restaurant | Select **5 guests** after the first lookup. | In **Inspector → Model**, `guests` changes from 4 to 5. Only 8 pm remains. |
| Inventory | Select **Red**, **Blue** and **Rosé**. | The counts are 12, 8 and 0. |
| Shared | Compare **Stock red** with **Shortage red**. Switch to **MCP** and select **Server setup**. | Both reads use the same staff permission. With 12 bottles in stock, 8 more are needed to reach 20. |
| Walkthrough | Return to **Chat**. Watch the first question about red bottles, then select **Reserve**. | **Reviewer** corrects blue to red. **Events** shows one lookup. The reservation stops before saving. |

The MCP view shows definitions. TypeScript displays a build-time `tools/list`
response. Python describes the registered reads locally. To send real MCP
requests, use the [TypeScript](typescript/examples.md#run-locally) or
[Python](python/examples.md#run-locally) examples.

## Compare chat and MCP offline

From the repository root, run one example. Setup downloads dependencies.
The example uses a scripted model and an in-process MCP client. You need
no API key, open port or running model.

**[TypeScript](../examples/typescript/tables.mjs)** · Node.js 22.19+

```sh
npm ci
node examples/typescript/tables.mjs
```

**[Python](../examples/python/shared.py)** · CPython 3.12+ in a virtual environment, Rust for the source build

```sh
python -m pip install './sdk/python[mcp]'
python -I examples/python/shared.py
```

The app calls `tables` directly, then chat and MCP call the same lookup
for four guests. All three should agree.

```text
App: 7 pm or 8 pm
Chat: 7 pm or 8 pm
MCP: 7 pm or 8 pm
```

Change `7 pm` to `6 pm` in the lookup and rerun the example. All three
lines should now say `6 pm or 8 pm`. Only the lookup knows the times.
The model is scripted to ask for four guests, so this checks the wiring
without testing a model's ability to choose a tool.

[Connect your TypeScript server](typescript/mcp.md#share-a-lookup) or
[Python server](python/mcp.md#share-a-lookup) to the same lookup.

## Run the booking demo offline

From the repository root, choose one SDK. Both demos use a scripted model
and a temporary SQLite database. If you already ran the shared lookup, skip installation. Running the
demo needs no API key or network connection.

**[TypeScript](../examples/typescript/approval.mjs)** · Node.js 22.19+

```sh
npm ci
node examples/typescript/approval.mjs
```

**[Python](../examples/python/recovery.py)** · CPython 3.12+ in a virtual environment, Rust for the source build

```sh
python -m pip install ./sdk/python
python -I examples/python/recovery.py
```

TypeScript gets the quote over MCP. Python gets it in chat. Both demos then
ask in chat to change the booking to three guests, simulate approval and
resend the same decision. Check that the quote leaves the booking unchanged
and the retry saves no extra change.

```text
Quote for four: ¥19,500. Booking still for two.
Awaiting approval: 2 → 3 guests, ¥11,500 → ¥15,500.
Approval retried. One change saved for three guests.
```

Try declining the same change in a fresh demo. Run
`node examples/typescript/approval.mjs --decline` or
`python -I examples/python/recovery.py --decline`. Check that the final line
says `Declined. Booking still for two.` Both demos simulate the decision.
In your app, wait for the guest to explicitly accept or decline the displayed offer.

[Add approval in TypeScript](typescript/confirmation.md) or
[Python](python/confirmation.md).

## Before accepting real changes

- **Access.** Switch users or venues. The previous booking must be unavailable. A view-only caller cannot discover or invoke the update.
- **Approval.** Change the price before the guest confirms. Show the new terms and require another decision.
- **Storage.** Restart a worker and resend the decision. Verify the booking version and a single receipt.
- **Recovery.** Drop the response after saving. Reconcile the original operation against its receipt before offering another change.

Keep the quote read-only over MCP. An MCP write needs its own host approval.
A chat decision belongs to its original thread. See [how each SDK handles MCP actions](sdk-differences.md#publish-actions-over-mcp).
