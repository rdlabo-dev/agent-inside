# Agent Inside Playground

[Open the Playground](https://docs.rdlabo.dev/projects/agent-inside/playground/). **Restaurant** automatically checks
availability for four guests. Select **5 guests**, then compare **Run 1** and
**Run 2** in **Inspector → Model**. The `guests` argument changes from 4 to 5,
and the available times narrow from 7 pm and 8 pm to 8 pm.

**Mock model** runs the selected SDK with scripted replies and simulated
token counts. Changing the language or demo starts a new thread. Walkthrough
always uses Mock model and stops before writing. After **Reserve**, choose
**Decline** to continue in the same conversation. Your previous connection
resumes when you leave Walkthrough.

Switch from **Chat** to **MCP** to compare the same source with the public
inputs and outputs. **Server setup** shows how the server receives the tools.
Choose **Tool source** to return. The lower panel shows the TypeScript
`tools/list` result array captured at build time or Python tools selected and described
by the Python MCP adapter. The demo intentionally exposes only reads. See [host-approved changes](../docs/guides/approval.md) for writes. Browsing definitions makes no model or tool calls.

Return to **Chat** to resume your conversation and draft. If you changed
the demo or language in MCP, the new mock thread runs its first lookup now.

## Change a booking

In Restaurant with **Mock model**, select **Change booking** or open the first
offer in [TypeScript](https://docs.rdlabo.dev/projects/agent-inside/playground/?demo=restaurant&scenario=reapproval)
or [Python](https://docs.rdlabo.dev/projects/agent-inside/playground/?demo=restaurant&scenario=reapproval&sdk=py).
No API key is needed.

1. Review the change from two guests ($100) to four ($200).
2. Select **Approve**. The demo raises the price before the SDK rechecks
   the offer. Your booking is still for two. The SDK asks again at $220.
3. Select **Approve $220** to save the change once, or **Decline** to keep the original booking.

Compare the runs in **Inspector → Model**. The tool stays `booking.update`
and the arguments stay `{"guests":4}`. Writes stay at zero until you approve
the new price. Neither decision calls the model.

The booking and receipts live only in this conversation. **New conversation**
resets the demo. Live providers and the MCP preview only get the table lookup.
See the [TypeScript](../docs/typescript/approval.md) and [Python](../docs/python/approval.md)
guides for storage and approval in an application.

## Find a table for four

Run the [TypeScript](../docs/typescript/README.md) or [Python](../docs/python/README.md) example without an API key. Both print the available times for four guests, `19:00, 20:00`.

## Use a live model

Select OpenRouter or Vercel AI Gateway and paste a temporary, spend-limited
key into the password field. The browser sends requests directly to the
selected provider. Use synthetic data. A single Send can share conversation
history, schemas and results across several paid model and review requests.
Provider access, browser cross-origin support and model availability apply.
Selecting a provider, resetting the conversation or clicking a live suggestion
does not start inference. Select Mock model or reload to discard the key.
A turn admits up to five steps with a 12,000-token threshold. A call in progress
can exceed that threshold. Set a spending limit with your provider.

ChatGPT sign-in is available only in the [local Playground](#local-development).

## Local development

After [building the SDKs](../CONTRIBUTING.md#build-and-check), run these checks from the repository root. The final browser test requires Google Chrome installed locally.

```sh
cd playground
npm ci
npm test
npm run build
node --test views.test.js
```

Run `npm start` in this directory for the dev server. Use mock data for standard tests and `npm run chatgpt` only for local sign-in testing.

Pyodide loads its matching Pydantic wheels at build time. The browser bundle serves them locally. The walkthrough keeps the reservation on the current thread. Choose **Decline** to continue without a write.
