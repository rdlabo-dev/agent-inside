# Agent API (Experimental)

Import `Agent` and `initialize` from the generated module. The following
fragment assumes a [stock tool](tools.md), [model callback](providers/README.md)
and authenticated session in a script beside `sdk/wasm/example.mjs`.

```js
import { readFile } from 'node:fs/promises';
import { Agent, initialize } from './dist/agent.mjs';

await initialize(await readFile(new URL('./dist/turn_probe_bg.wasm', import.meta.url)));
const agent = new Agent({ model, tools: { stock }, authorize: () => session.canRead });
const text = await agent.run('How many red bottles remain?');
```

The promise resolves to text. Handle a rejection before displaying a result.
A revoked read must not fall back to a cached count. Omit `maxSteps` to
use the runtime default. The agent closes its own turn even on failure.
For host-managed receipts see the [API index](reference.md).

[TypeScript guide](../typescript/api.md) · [Wasm overview](../wasm/README.md)
