# Model API reference (TypeScript)

## What `model` accepts

Pass the model returned by your provider as `model` to `createAgent()`. For example, in `openai('gpt-4.1')` the `openai()` function takes a model name. The agent calls `doGenerate()` on the returned object.

| Property | Accepted types |
| --- | --- |
| `model` | A `LanguageModelV4` from `@ai-sdk/provider` or an implementation of `Pick<LanguageModelV4, 'doGenerate'>`. Both can include `reviewer?: DecisionProvider`. For [routing](#route-questions-by-difficulty), assign a model to each key in `{ routine, reasoning, advanced }`. |
| `reviewer` | A language model, an AI SDK `Experimental_DecisionModelV4` or a [`DecisionProvider`](typescript-model-providers.md#custom-decision-providers) function from `@agent-inside/core`. |

- [Model providers and supported features](typescript-model-providers.md)
- [Files and typed replies](../typescript/agent.md#attach-images-and-pdfs)
- [Request context](context.md)

## Route questions by difficulty

Set `model` to an object containing all three models, `{ routine, reasoning, advanced }`. Each value accepts the [same types as a single model](#what-model-accepts).

| Tier | Purpose |
| --- | --- |
| `routine` | Classification and simple lookups |
| `reasoning` | Decisions based on multiple results |
| `advanced` | Planning with multiple constraints |

### How the SDK selects a model

With all three tiers configured, the SDK makes one extra call to `routine` for each new question. This takes time and counts toward the token budget. Classification uses only the question text, so it can miss details in earlier messages, files, tools or app instructions.

If the classifier returns an invalid result or selects `routine` with less than 80% confidence, the SDK uses `reasoning`.

The selected model proposes calls and writes the reply. A successful lookup keeps the same model. When a proposal needs correction, the next attempt moves up one tier, stopping at `advanced`. A new question starts a fresh selection, even in the same thread. Approving, rejecting and restoring skip classification.

## Choose a reviewer

Use `false` to [skip model review](../typescript/agent.md#choose-a-reviewer) when creating the agent. Otherwise the SDK uses the following rules.

### Reviewer selection order

With three tiers, `model` in the list below refers to `routine`. It also handles history compression. Changing tiers during a turn leaves the reviewer unchanged.

1. An explicit `reviewer` passed to `createAgent` takes precedence.
2. Otherwise the SDK uses `model.reviewer` if the provider supplies one, as `workersProvider` does.
3. Otherwise `model` reviews its own proposals.

The SDK selects the reviewer when you create the agent. If the reviewer fails to return a valid verdict, the SDK stops the turn without switching reviewers.

### Override `reviewer`

Omit `reviewer` to use the default. To override it, choose one of these alternatives.

| Review option | Value of `reviewer` | How it evaluates a proposal |
| --- | --- | --- |
| Another language model | `google('gemini-2.5-flash')` | The model reads the review instructions and returns a verdict. |
| Decision model | `google.decisionModel('gemini-decision-2')` | The Decisions endpoint selects one of the choices supplied by the SDK. |
| Custom decision service | A `DecisionProvider` function | Your adapter maps the service response to a choice from the SDK’s criteria. |

For requests with attachments and available tools, choose a language model that supports the file formats. A text-only decision model causes the SDK to reject the request before generating a proposal or reply. With three tiers, you may already have incurred a classification charge.

### What the reviewer checks

- For tool calls, the reviewer can reject arguments such as six guests when the user asked for four. The SDK skips the call and asks the model to correct the proposal or seek clarification. The SDK allows only one additional review of the same lookup. If the model repeats a rejected change without a new lookup, the SDK prompts it to ask the user for clarification or explain what remains unclear.
- When tools that can make changes are available, the reviewer also checks generated replies for false claims that a change succeeded. It can request a correction within the remaining turn budget. The SDK skips this check when no such tools are available.

Review counts toward the turn budget. The reviewer sees argument descriptions and, for lookups involving multiple tools, the names and fields of other authorized lookups. A favorable verdict does not replace [user approval](../typescript/approval.md) for changes.


[Decision endpoints and provider setup](typescript-model-providers.md#decision-endpoint-support)
