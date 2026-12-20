# Choose a connection

Keep the [table lookup](../README.md#ask-about-a-table) when you switch
models. Choose the connection your server already has.

Start with the [direct Chat Completions adapter](chat-completions.md) if
your endpoint supports forced function selection and `parallel_tool_calls`.
If your app already uses an
AI SDK model, keep it and use the [AI SDK adapter](#ai-sdk). Both paths
accept the same application tools.

| Implementation | Answer models | Classification and review |
| ------------------------------------------ | ---------------------------------------- | ---------------------------------------- |
| [Chat Completions](chat-completions.md) | OpenAI-compatible text model | Separate function call on the same or another endpoint |
| [AI SDK](#ai-sdk)                          | One or more compatible tool-calling models | A model or decision function |
| [OpenRouter](openrouter.md)    | OpenRouter AI SDK provider               | `openRouterJev(client.alpha.decisions)`  |
| [Vercel AI Gateway](vercel.md) | AI SDK Gateway                           | Gateway Decisions with `typesafe-ai/jev` |
| [Cloudflare AI](cloudflare.md) | Workers AI binding                       | `workersJev(env.AI, env.GATEWAY_ID)`     |

The root entry accepts direct providers without AI SDK or Zod.
For AI SDK models, import `createAgent` from `@agent-inside/core/ai-sdk`.
Keep importing `tool` from `@agent-inside/core`.
No Cloudflare runtime or OpenRouter client is required by the core.

With a single model, automatic routing skips classification when there
is no read to select. Generation still runs. Proposed operations are reviewed before dispatch. An explicit
classifier still receives the request. The AI SDK preset needs a model
that can produce structured decisions. A custom `defineProvider` only needs `models` and `generate`.
The default decision adapter requests a single function named `decide`.
Supply `decide` explicitly to use a dedicated classification and review service.
The direct runtime requires function calling even for text replies.
Only tools declared as reads qualify for a required lookup. If none are
available, the run stops before another generation.

## What stays the same

Use `createAgent({ model, tools })` with either import. Register tools with `tool({ kind: ToolKind.Read, ... })`,
`ToolKind.Action` or `ToolKind.Proposal` on every preset. Use
`thread.run(message)` and read `turn.text`, `turn.usage` and
`turn.trace` across providers. Use [scoped threads](../conversations.md#continue-a-thread) for persistence.
Pass `limits.tokenBudget` on each run with any preset.

The root API returns a string in `text` for both `agent.run` and `thread.run`.
Both transports return [Action replies](../conversations.md#actions-and-existing-tools) directly.
Use [typed replies](../structured.md) for application-specific results.

## When the transport matters

|                       | AI SDK models, OpenRouter, Vercel            | Direct Workers binding                                                                                                 |
| --------------------- | -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Application tools | Declare with Core `tool`                  | Declare the operation with `ToolKind`                                                                  |

For a project without AI SDK, use the [SDK-free Worker handler](../../../examples/typescript/worker.mjs).
Use `enabled` on application tools. For provider-executed tools, choose an agent with only the permitted tools before calling the provider.
Use a [screen plan](../screen.md) for UI proposals and per-screen presentation.

## AI SDK

Install `ai@^7.1.15`, `@ai-sdk/provider-utils@^5.0.96` and the matching model package. Start with one AI SDK model that supports tool calls and structured output.
Use the same instance for all three tiers and for routing and review.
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

Switch to a direct connection by replacing the model construction and its import.
Keep the same catalog, authorization and approval storage. Configure review routing
and model tiers on the connection.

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
  decide: reviewer,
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

### Workers request deadlines

Use `agent.run(message, { limits: { timeoutMs: 100_000 } })` for a fresh
deadline on each run. Classification, generation and retries share the
remaining time. Workers `timeoutMs` caps each generation (minimum 1000 ms).

## Connect your own model service

Use `defineProvider` from `@agent-inside/core/provider` to supply a tool-calling model. The adapter entry has no SDK dependency.

```ts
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

## Attachments with AI SDK models

Declare the accepted MIME types and total byte limit for each eligible model.
Use the model ID reported by the SDK. Keep IDs unique across providers.

```ts
const agent = createAgent({
  model: { routine: small, reasoning: vision, advanced: vision },
  decide,
  media: { [vision.modelId]: { mediaTypes: ['image/png'], maxBytes: 500_000 } },
});

const result = await agent.run({
  content: [
    { type: 'text', text: 'Describe the label.' },
    { type: 'image', mediaType: 'image/png', data: pngBytes },
  ],
});
```

Use trusted, validated bytes (`Uint8Array`) for image, audio and file parts.
The host verifies the file matches its declared MIME type. Core rejects conflicting image signatures before routing. Each request accepts
up to 32 parts and 10 MiB of binary data. Provider prompt limits still apply.
If no model accepts all attachments, the request rejects before loading history.
For requests with attachments, any SDK `unsupported` warning stops generation.
Usage still counts. The runtime discards the answer and any proposed operations
because providers choose their own warning labels.
If the difficulty exceeds the available tiers, generation stops.

By default only the generation model receives the bytes. Text reviewers can check relevance
and business evidence but cannot verify a transcription or visual observation.
Conversation history keeps placeholders and the answer, which can include
sensitive information. Send the attachment again for a new inspection.
For recovery, configure [artifact storage](../execution.md#durable-attachments).

### Review images and audio

To check a transcription, visual observation or proposed operation against
the original input, opt in to a separate trusted reviewer. Declare its
accepted MIME types and total byte limit independently of generation.

```ts
import { createAgent } from '@agent-inside/core/ai-sdk';

const agent = createAgent({
  model: vision,
  decide,
  media: { [vision.modelId]: { mediaTypes: ['image/png'], maxBytes: 500_000 } },
  reviewMedia: {
    mediaTypes: ['image/png'],
    maxBytes: 500_000,
    decide: trustedReviewer,
  },
});
```

Each proposal review can send the attachments again. Only configure a service
authorized to receive both the original input and the review evidence.
A custom decision callback receives a fresh ordered copy in `input.media`,
including text parts. Classification, compaction and text-only turns continue
to use `decide` without media. A review can reject an operation. Approval and
application permissions remain necessary for a write.

When enabled, media review requires every attachment to be an admitted image
or audio clip. A file part, an unsupported MIME type or an excessive byte count
rejects the request before inference. An SDK unsupported warning invalidates
the verdict and usage still counts. The operation cannot proceed on a
text-only fallback.

For a custom review callback, declare the settings with `satisfies AgentOptions`
from `@agent-inside/core/ai-sdk` so TypeScript infers the decision input and signal.

## Verify attachment support

After building, run `node --test sdk/typescript/core/test/media-providers.test.mjs`.
This checks the serialized requests from OpenAI Chat and Responses, Gemini,
Vertex Express, Anthropic and OpenRouter with an offline transport. It covers
JPEG, PNG, ordered pairs, action and answer review, and refusal to execute
after an invalid review. WAV checks cover Chat, Gemini, Vertex and OpenRouter.
An adapter accepting bytes does not establish a particular model's capabilities.

For a **paid**, opt-in check, prepare two synthetic solid blue images of the
same item. Supply a model configured for image input, tool calls and structured
review. Run each case separately under your provider's spending limits.

```js
import { readFile } from 'node:fs/promises';
import { checkLabels } from './eval/media.mjs';

const jpg = { mediaType: 'image/jpeg', data: await readFile('blue.jpg') };
const png = { mediaType: 'image/png', data: await readFile('blue.png') };
for (const images of [[jpg], [png], [jpg, png]]) {
  console.log(await checkLabels(model, images));
}
```

The check requires exactly one lookup for blue and a final count of 17.
For multiple images, say whether they show different products or different
views of one product. A completed run alone cannot establish a correct lookup.

## Compare transports offline

[The adapter comparison](../../../eval/provider-parity.mjs) sends the same stock
question through three clients with mocked responses and a separate decision
model. All three read once and report the same fixture usage. The request
formats differ even when the answers match.

| Client | Decision request | Generation cap | Parallel calls with one allowed read |
| --- | --- | --- | --- |
| `openAICompatible` | Forced `decide` function | `max_completion_tokens` | Explicitly disabled |
| AI SDK with `createOpenAICompatible` | JSON schema with structured outputs enabled | `max_tokens` | Field omitted |
| AI SDK with Cloudflare `createAI` | JSON schema | `max_completion_tokens` | Field omitted |

For endpoints that require forced function selection or the explicit parallel
call flag, keep the direct adapter. The Cloudflare binding test verifies the
gateway ID, cache, logging and timeout options on Chat Completions.
It does not establish parity with Workers Responses streaming or Jev.
These are wire-format tests. They do not measure live quality or pricing.

After building the workspace, run the optional comparison from the repository root
in an isolated directory to avoid adding vendor packages to the SDK.

```sh
work=$(mktemp -d)
cp eval/provider-parity.mjs "$work/"
(
  cd "$work" || exit 1
  npm init -y
  npm install --ignore-scripts ai@7.1.15 zod@4.6.7 agents@0.37.1 @ai-sdk/openai-compatible@3.0.109
)
mkdir -p "$work/node_modules/@agent-inside/core"
cp -R sdk/typescript/core/dist sdk/typescript/core/package.json sdk/typescript/core/turn.wasm "$work/node_modules/@agent-inside/core/"
node --test "$work/provider-parity.mjs"
```
