# Model API reference (TypeScript)

## What `model` accepts

Start with one [language model](typescript-model-providers.md) in `createAgent()`. A single model handles every request without a classification call. Omit `router` in this configuration.

| Property | Accepted values |
| --- | --- |
| `model` | Pass a `LanguageModelV4` from `@ai-sdk/provider` or an implementation of `Pick<LanguageModelV4, 'doGenerate'>`. For [routing](#route-questions-by-difficulty), pass an object with one model for each of `routine`, `reasoning` and `advanced`. |
| `router` | Optional with three tiers only. Pass one language model to classify each new question. Defaults to `routine`. |

When streaming, the SDK uses `doStream` if the model implements it. A model that only supports buffered responses should provide just `doGenerate`. A failed stream request ends the turn without issuing a second request.

## Route questions by difficulty

| Tier | Example request |
| --- | --- |
| `routine` | “What time does the restaurant open?” |
| `reasoning` | “Which menu costs less for six people after service charges?” |
| `advanced` | “Plan three dinners for six guests on a $300 budget, accounting for allergies and opening hours.” |

See [the routing example](../typescript/agent.md#route-questions-by-difficulty) for provider setup and a lookup that uses multiple tools.

### How the SDK selects a model

1. The router receives the current question and classification instructions. The SDK excludes prior messages, app instructions, tools, attachments and screen data. A follow-up like “And tomorrow?” may lack context for classification.
2. The router returns a tier and a confidence score. An invalid classification or a `routine` choice below 80% confidence falls back to `reasoning`.
3. The selected model receives the [authorized context](context.md), proposes tool calls and writes the reply. A successful lookup keeps the same tier. A correction can raise the tier by one, up to `advanced`.

Classification adds one request per question, including follow-ups in a saved thread. It counts toward the [token budget](../typescript/agent.md#set-a-token-budget). Approvals, rejections and restores skip classification. The `routine` model still handles conversation compression when you supply a separate router.

## Migrate from model review

Remove `reviewer` from the agent options and model. Replace decision adapters with [language model providers](typescript-model-providers.md) if you use routing. Use `router` only to select a tier before generation. The SDK no longer asks a second model to check proposed calls or completion claims.

The decision-only imports `@agent-inside/core/openrouter` and `@agent-inside/core/vercel`, the `workersJev` helper and the `DecisionProvider` type have been removed. `workersProvider` still generates answers. Remove handlers for the `review` progress stage, `tool.review`, `answer.review` and `verdict`.

Check every call that sets `preview: false`. These changes run without a second model check or human confirmation. Keep immediate execution only for actions the host can safely authorize on that basis.

Input validation can accept six guests when the user asked for four. Show the exact target and terms during [approval](../typescript/approval.md#request-approval-in-chat). Recheck permissions and business rules at execution and use the service receipt to confirm a change.
