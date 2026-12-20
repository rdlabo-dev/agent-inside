# Choose a connection

Keep the [table lookup](../README.md#ask-about-a-table) and choose the import for your model.
Always import `tool` and `ToolKind` from `@agent-inside/core`.

| I have… | Import `createAgent` from | Pass as `model` |
| --- | --- | --- |
| An AI SDK model | `@agent-inside/core/ai-sdk` | [The model itself](#ai-sdk) |
| An OpenAI-compatible endpoint | `@agent-inside/core/ai-sdk` | [A compatible provider model](chat-completions.md) |
| An OpenRouter or Vercel account | `@agent-inside/core/ai-sdk` | [OpenRouter](openrouter.md) or [Gateway](vercel.md) model |
| A Workers AI binding | `@agent-inside/core` | [`workersProvider`](cloudflare.md) |
| My own transport | `@agent-inside/core` | [`defineProvider`](#connect-your-own-model-service) |

## AI SDK

Install `ai@^7.1.15`, `@ai-sdk/provider-utils@^5.0.96`, `zod@^4.5.4` and the matching model package. Start with one AI SDK model that supports tool calls and structured output.
A single model handles generation, routing and review by default.
Each stage still makes its own billable call.

```ts
import { ToolKind, tool } from '@agent-inside/core';
import { createAgent } from '@agent-inside/core/ai-sdk';
import type { LanguageModel } from 'ai';
import { z } from 'zod';

export function connect(model: LanguageModel, count: (sku: string) => number) {
  const tools = {
    stock: tool({
      kind: ToolKind.Read,
      description: 'Check stock by SKU',
      inputSchema: z.object({ sku: z.string() }),
      outputSchema: z.number().int(),
      execute: ({ sku }) => count(sku),
    }),
  };
  return createAgent({ model, tools });
}
```

For [images and audio](../client-input.md#attachments-with-ai-sdk-models), declare
the supported formats on each eligible model. Only register remote tools the caller
may use. Provider tools requiring SDK approval are rejected because the host cannot
intervene before remote execution.

### Separate generation and decisions

```ts
import { createAgent } from '@agent-inside/core/ai-sdk';
import { openai } from '@ai-sdk/openai';

const agent = createAgent({ model: openai('gpt-6-luna'), tools });
const tiered = createAgent({
  model: {
    routine: openai('gpt-6-luna'),
    reasoning: openai('gpt-6.1-terra'),
    advanced: openai('gpt-6.3-astra'),
  },
  decide: openai('gpt-6-luna'),
  tools,
});
```

Pass a model instance or an AI SDK model ID. Supply all three tiers when routing.
Omit `decide` to use the single model or the routine tier for decisions.
Pass another structured-output model to direct decisions to that model.
Both forms skip classification when the model is fixed and there is no read to select.
Proposed operations still require review. A decision callback requests explicit classification,
even on a single model with no reads.

Use `decisions(model)` from `@agent-inside/core/ai-sdk` when you need a callback
to instrument or pass to a direct transport, e.g. `defineProvider({ models, generate, decide: decisions(reviewer) })`.

Choose models in order of capability. The runtime starts at the first
eligible tier that meets the requested difficulty and moves up on retry.
Provider charges never change the selected model.

The AI SDK adapter
asks for confidence on routing decisions. A missing score cannot select
the routine tier or force a particular read. Reviews remain categorical.

A custom decision function receives `{ state, questions }` and an optional
`AbortSignal` as its second argument
and returns `{ answers, tokens }` with optional model, input/output counts
and cost. See the linked provider examples for working configurations.

## Connect your own model service

Use `defineProvider` from `@agent-inside/core/provider` to supply a tool-calling model. The adapter entry has no SDK dependency.

```ts
import { createAgent } from '@agent-inside/core';
import { defineProvider } from '@agent-inside/core/provider';

const model = defineProvider({
  models: 'inventory-model',
  generate,
});
const agent = createAgent({ model, tools });
```

By default the same transport handles decisions. Set `decide` to another model ID on that transport or pass a callback.
`decide(input, signal)` answers the supplied choice questions for routing and
review. `generate(query)` receives the selected model, messages in `input`,
tool declarations, an optional required tool name and the cancellation signal.
Return calls with parsed arguments and report token usage on both paths.
Enforce `query.maxOutputTokens` whenever supplied.

Omitting `capabilities` assumes tool support and rejects runs requesting an output cap before inference.
To support caps, supply `capabilities: { 'inventory-model': { tools: true, maxOutputTokens: true } }` and enforce the limit in the transport.
For tiered routing, pass `models: { routine, reasoning, advanced }`. An explicit capability map must cover every model ID. The runtime promotes a tier to the next capable
tier before classification, including for retries and summaries. The advanced
tier must support tools because even the final reply uses a tool. If it cannot
enforce an explicit output cap, the run is rejected before inference.

The default decision adapter asks for one function named `decide`.
Even text answers require function calling. Proposed operations are reviewed
before dispatch. Each generation and decision contributes to usage.
