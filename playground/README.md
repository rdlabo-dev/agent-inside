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

## Find a table for four

Run the [TypeScript](../docs/typescript/README.md) or [Python](../docs/python/README.md) example without an API key. Both print the available times for four guests, `19:00, 20:00`.

## Use a live model

On compatible desktop Chrome, choose **Chrome AI** and confirm **Use Chrome AI**.
The first setup may download several GB. Try **5 guests** and press **Send**.
Both the TypeScript and Python demos use Chrome in the browser for inference.
This experimental option requires no API key. If setup fails, the previous
selection remains active. Check the model picker before sending.
[Connect your own tools](../docs/typescript/models.md#use-chrome-ai-on-device-experimental).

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
