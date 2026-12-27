# Model API reference (Python)

## What `model` accepts

Start with one [language model](python-model-providers.md) in `Agent()`. A single model handles every request without a classification call. Omit `router` in this configuration.

| Argument | Accepted values |
| --- | --- |
| `model` | Pass an object with a `generate` method. For [routing](#route-questions-by-difficulty), pass a dictionary with one model for each of `routine`, `reasoning` and `advanced`. |
| `router` | Optional with three tiers only. Pass one language model to classify each new question. Defaults to `routine`. |

## Route questions by difficulty

| Tier | Example request |
| --- | --- |
| `routine` | “What time does the restaurant open?” |
| `reasoning` | “Which menu costs less for six people after service charges?” |
| `advanced` | “Plan three dinners for six guests on a $300 budget, accounting for allergies and opening hours.” |

See [the routing example](../python/agent.md#route-questions-by-difficulty) for provider setup and a lookup that uses multiple tools.

### How the SDK selects a model

1. The router receives the current question and classification instructions. The SDK excludes prior messages, app instructions, tools, attachments and screen data. A follow-up like “And tomorrow?” may lack context for classification.
2. The router returns a tier and a confidence score. An invalid classification or a `routine` choice below 80% confidence falls back to `reasoning`.
3. The selected model receives the [authorized context](context.md), proposes tool calls and writes the reply. A successful lookup keeps the same tier. A correction can raise the tier by one, up to `advanced`.

Classification adds one request per question, including follow-ups in a saved thread. It counts toward the [token budget](../python/agent.md#set-a-token-budget). Approvals, rejections and restores skip classification. The `routine` model still handles conversation compression when you supply a separate router.

## Migrate from model review

Remove the `reviewer` argument and any calls to `decision()` or `decision_model()`. Custom models only need [`generate`](python-model-providers.md#implement-generate). The SDK no longer calls a custom model's `review()` method, even when it previously checked proposals and completion claims by default. Use `router` only to select a tier before generation.

Remove handlers for the `review` progress stage, `tool.review`, `answer.review` and `verdict`.

Check every call that sets `preview=False`. These changes run without a second model check or human confirmation. Keep immediate execution only for actions the host can safely authorize on that basis.

Input validation can accept six guests when the user asked for four. Show the exact target and terms during [approval](../python/approval.md#request-approval-in-chat). Recheck permissions and business rules at execution and use the service receipt to confirm a change.
