# @agent-inside/otel

When “For six?” takes longer than the first lookup, trace the follow-up
to see how much time went into model calls and the tool itself.

Configure your OpenTelemetry SDK in the host before creating the observer.

```sh
npm install @agent-inside/core @agent-inside/otel '@opentelemetry/api@^1.10.0'
```

Keep your existing [provider and tools](https://github.com/rdlabo-dev/agent-inside/blob/main/docs/typescript/api.md#create-an-agent) and pass `onEvent` to each run you want to trace.
For AI SDK providers, import `createAgent` from `@agent-inside/core` and pass the model directly.

```ts
import { createAgent } from '@agent-inside/core';
import { openTelemetry } from '@agent-inside/otel';

const agent = createAgent({ model, tools });
const onEvent = openTelemetry();
await agent.run(message, { onEvent });
```

Reuse `onEvent` across runs, including concurrent requests. Pass `{ tracer, meter }` to use specific instruments. The observer captures the active context at run start. Run and tool histograms use `gen_ai.invoke_agent.duration` and `gen_ai.execute_tool.duration` in seconds. Inspect stage spans for timing and the `agent.tokens` span attribute for combined token counts. Cancellation closes remaining spans. Tool and model names are visible. Keep identifiers free of user data. Prompts, responses, tenant IDs, arguments and exception messages are omitted.

Telemetry is best effort. Use `turn.usage` for billing and reconcile missing counts with the provider.

## Upgrading tools

Treat tool events as telemetry. Use the application journal for write recovery and keep private previews out of spans.
See the [changelog](https://github.com/rdlabo-dev/agent-inside/blob/main/CHANGELOG.md) for release changes.
