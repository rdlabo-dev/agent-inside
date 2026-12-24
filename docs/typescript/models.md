# Models · TypeScript

The model reads a question, proposes tool calls and writes a reply. The reviewer checks proposals before your app runs them. A single language model can do both jobs. Choose a model that supports function calling when you use tools.

## Connect a model

The `@ai-sdk/openai` provider uses `OPENAI_API_KEY` on the server. The example extracts the party size from a sentence without tools and keeps the conversation in memory. Hosted calls may incur charges.

```ts
import { createAgent, memoryStorage } from '@agent-inside/core'
import { openai } from '@ai-sdk/openai'

const storage = memoryStorage()
const model = openai('gpt-4.1')
const agent = createAgent({ model })
const result = await agent.run('A guest asks for a table for four. Reply with the number of guests in digits.', { storage })
if (result.status === 'completed') console.log(result.output)
```

### Verify the connection

Expect `4` in the reply. `openai` selects the model by ID.

### What `model` accepts

Pass the object returned by `openai('gpt-4.1')`. The string selects a model at the provider. The agent calls `doGenerate` on the resulting object.

| Option | Accepted type |
| --- | --- |
| `model` | `LanguageModelV4` from `@ai-sdk/provider` or an object implementing `Pick<LanguageModelV4, 'doGenerate'>`. Either may include `reviewer?: DecisionProvider`. For [routing](#route-questions-by-difficulty), use `{ routine, reasoning, advanced }` with one such model per key. |
| `reviewer` | One language model, an AI SDK `Experimental_DecisionModelV4`, or a [`DecisionProvider`](#custom-decision-providers) function from `@agent-inside/core`. |

<a id="send-an-image"></a>
<a id="send-multiple-files"></a>
<a id="request-a-typed-reply"></a>
<a id="supply-app-facts-for-one-turn"></a>

[Files and typed replies](inputs.md) · [Request context](../guides/context.md)

## Route questions by difficulty

Pass a single model to skip difficulty classification. If you want to reserve a more capable model for harder questions, pass all three tiers together. The same agent can answer a simple lookup and then handle a complex follow-up.

```ts
const routedAgent = createAgent({
  model: {
    routine: openai('gpt-4.1-nano'),
    reasoning: openai('gpt-4.1-mini'),
    advanced: openai('gpt-4.1'),
  },
})
const plan = await routedAgent.run('Plan three dinners for six guests on a $300 budget.', { storage })
if (plan.status === 'completed') console.log(plan.output)
```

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

Change the connection, then repeat the same check. This lets you compare providers without changing your tools.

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

For “Which times are available for four tonight?”, `model` proposes a `tables` lookup. The reviewer checks that the proposed guest count matches the request. After the lookup, `model` writes the reply. The reviewer never selects a tier.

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

### Example with a separate reviewer

The app supplies a `tables` lookup that returns 19:00 and 20:00 for four guests. The Google reviewer uses `@ai-sdk/google` and `GOOGLE_GENERATIVE_AI_API_KEY`.

```ts
import { createAgent } from '@agent-inside/core'
import { openai } from '@ai-sdk/openai'
import { google } from '@ai-sdk/google'

const model = openai('gpt-4.1')
const reviewer = google('gemini-2.5-flash')
const agent = createAgent({ model, reviewer, tools: { tables } })
const result = await agent.run('Which times are available for four tonight?', { storage })
if (result.status === 'completed') console.log(result.output)
```

Here the OpenAI model proposes the lookup and Google reviews it. If accepted, `tables` supplies both times and the OpenAI model writes the reply. To use a decision model for the same lookup, only the value of `reviewer` changes.

### What the reviewer checks

- Tool calls. If the guest asks for four seats and the model proposes six, the reviewer can reject the arguments. The SDK skips that call and lets the model correct it or ask for clarification.
- Generated replies. When an action is available, the reviewer also checks whether a reply claims a change that never happened. The SDK can ask the model to correct a false claim within the remaining turn budget. Read-only turns skip this check.

Review shares the turn budget. The reviewer sees argument descriptions and, for multi-tool lookups, the names and fields of other authorized reads. A successful review cannot supply a guest’s [approval](approval.md).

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
