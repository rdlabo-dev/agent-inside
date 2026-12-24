# Model API reference · TypeScript

## What `model` accepts

Pass the object returned by `openai('gpt-4.1')`. The string selects a model at the provider. The agent calls `doGenerate` on the resulting object.

| Option | Accepted type |
| --- | --- |
| `model` | `LanguageModelV4` from `@ai-sdk/provider` or an object implementing `Pick<LanguageModelV4, 'doGenerate'>`. Either may include `reviewer?: DecisionProvider`. For [routing](#route-questions-by-difficulty), use `{ routine, reasoning, advanced }` with one such model per key. |
| `reviewer` | One language model, an AI SDK `Experimental_DecisionModelV4`, or a [`DecisionProvider`](#custom-decision-providers) function from `@agent-inside/core`. |

<a id="send-an-image"></a>
<a id="send-multiple-files"></a>
<a id="request-a-typed-reply"></a>
<a id="supply-app-facts-for-one-turn"></a>

[Files and typed replies](../typescript/agent.md#files) · [Request context](../guides/context.md)

## Route questions by difficulty

| Tier | Example request |
| --- | --- |
| `routine` | “What time does the restaurant open?” |
| `reasoning` | “Which menu costs less for six people after service charges?” |
| `advanced` | “Plan three dinners for six guests on a $300 budget, accounting for allergies and opening hours.” |

### How the agent selects a model

With all three tiers configured, the SDK makes one extra call to `routine` for each new question. This takes time and counts toward the token budget. Classification uses only the question text, so it can miss details in prior messages, files, tools or app instructions.

If the classifier returns an invalid result or selects `routine` with less than 80% confidence, the SDK uses `reasoning`.

The selected model proposes calls and writes the reply. A successful lookup keeps the same model. When a proposal needs correction, the next attempt moves up one tier, stopping at `advanced`. A new question starts a fresh selection, even in the same thread. Approving, rejecting and restoring skip classification.

## Swap the connection

Change the connection in [Quick Start](../typescript/README.md#2-use-the-tool-in-chat) and repeat the lookup. This lets you compare providers without changing your tools.

| Provider | Connection |
| --- | --- |
| OpenAI | `openai(id)` |
| Anthropic | `anthropic(id)` from `@ai-sdk/anthropic` |
| Google | `google(id)` from `@ai-sdk/google` |
| OpenRouter | [Playground provider](../../playground) |
| Vercel | `gateway(id)` from `ai` |
| Workers AI | `createOpenAI({baseURL, apiKey}).chat(id)` |
| LiteLLM | Use a configured compatible endpoint |

`openai(id)` uses the Responses API. Use `openai.chat(id)` for Chat Completions endpoints.

### Check endpoint support

Check tool calls, supported file formats and typed replies on your chosen endpoint. [Transport tests](../../test/providers.mjs) use the official SDKs with local responses.

<a id="choose-a-separate-reviewer"></a>
<a id="decision-models"></a>

## Choose a reviewer

### How the SDK selects the reviewer

With three tiers, `model` in the list below refers to `routine`. It also handles history compression. Changing tiers during a turn leaves the reviewer unchanged.

1. An explicit `reviewer` on `createAgent` takes precedence.
2. Otherwise the SDK uses `model.reviewer` if the provider supplies one, as `workersProvider` does.
3. Otherwise `model` reviews its own proposals.

The SDK selects the reviewer when creating the agent. If the reviewer cannot return a valid verdict, the turn stops without switching reviewers.

### When to set `reviewer`

Omit `reviewer` to use the default. To override it, choose one of these alternatives.

| Review option | Value of `reviewer` | How it evaluates a proposal |
| --- | --- | --- |
| Another language model | `google('gemini-2.5-flash')` | The model reads the review instructions and returns a verdict. |
| Decision model | `google.decisionModel('gemini-decision-2')` | The Decisions endpoint selects one of the choices supplied by the SDK. |
| Custom decision service | A `DecisionProvider` function | Your adapter maps the service response to a choice from the SDK’s criteria. |

For requests with attachments and visible tools, choose a language model that supports the file formats. With a text-only decision reviewer, the SDK rejects those requests before generating a proposal or reply. With three tiers, the classification call may already have incurred a charge.

### What the reviewer checks

- Tool calls. If the guest asks for four seats and the model proposes six, the reviewer can reject the arguments. The SDK skips that call and lets the model correct it or ask for clarification.
- Generated replies. When an action is available, the reviewer also checks whether a reply claims a change that never happened. The SDK can ask the model to correct a false claim within the remaining turn budget. Read-only turns skip this check.

Review shares the turn budget. The reviewer sees argument descriptions and, for multi-tool lookups, the names and fields of other authorized reads. A successful review cannot supply a guest’s [approval](../typescript/approval.md).

### Decision endpoint support

TypeScript accepts AI SDK v4 decision models that support choice questions and expose the original decision response, including OpenAI, Google and AI Gateway. Use a regular language model for Claude.

For an existing decision service, these adapters also work as `reviewer`.

| Import from | Pass as `reviewer` |
| --- | --- |
| `@agent-inside/core/openrouter` | `openRouterJev(client.decisions)` with the OpenRouter SDK v1 Decisions resource |
| `@agent-inside/core/vercel` | `vercelDecisions(gatewayKey)` |
| `@agent-inside/core/cloudflare` | `workersJev(env.AI, gatewayId)` |

The Workers AI Responses adapter uses a Workers AI binding, a configured gateway and `@ai-sdk/openai`. Import `workersProvider` from `@agent-inside/core/cloudflare` and pass `workersProvider(env.AI, gatewayId, 'gpt-4.1')` as `model`. This pairs OpenAI generation with Workers Jev review.

### Custom decision providers

A `DecisionProvider` receives an input object and an optional `AbortSignal`. Return a promise containing the decision.

| Field | Type | Direction | Meaning |
| --- | --- | --- | --- |
| `instructions` | string | Input | Review instructions. |
| `messages` | LanguageModelV4Prompt | Input | Conversation to review. |
| `criteria` | Record of strings | Input | Allowed choices and their criteria. |
| `choice` | string or `null` | Output | Selected key or an inconclusive result. |
| `tokens` | number | Optional output | Total usage for this review. |
