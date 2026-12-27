# Model API reference (Python)

## What `model` accepts

Pass the object returned by `create_openai(client)("gpt-4.1")`. The string selects a model at the provider. The agent calls methods on the resulting object.

| Argument | Python type annotation | Required behavior |
| --- | --- | --- |
| `model` | `object` | Provide `generate` for proposals and replies, plus `review` when the same object handles review. For [routing](#route-questions-by-difficulty), pass a dict with a model for each of `routine`, `reasoning` and `advanced`. |
| `reviewer` | `Any` | Provide `review`. A chat adapter, a decision adapter or a [custom implementation](python-model-providers.md#custom-providers) can supply it. |

- [Model providers and supported features](python-model-providers.md)
- [Files and typed replies](../python/agent.md#attach-images-and-pdfs)
- [Request context](context.md)

## Route questions by difficulty

| Tier | Example request |
| --- | --- |
| `routine` | “What time does the restaurant open?” |
| `reasoning` | “Which menu costs less for six people after service charges?” |
| `advanced` | “Plan three dinners for six guests on a $300 budget, accounting for allergies and opening hours.” |

### How the SDK selects a model

With all three tiers configured, the SDK makes one extra call to `routine` for each new question. This takes time and counts toward the token budget. Classification uses only the question text, so it can miss details in earlier messages, files, tools or app instructions.

If the classifier returns an invalid result or selects `routine` with less than 80% confidence, the SDK uses `reasoning`.

The selected model proposes calls and writes the reply. A successful lookup keeps the same model. When a proposal needs correction, the next attempt moves up one tier, stopping at `advanced`. A new question starts a fresh selection, even in the same thread. Approving, rejecting and restoring skip classification.

## Choose a reviewer

Use `False` to [skip model review](../python/agent.md#choose-a-reviewer) when creating the agent. Otherwise the SDK uses the following rules.

### Reviewer selection order

With three tiers, `model` in the list below refers to `routine`. It also handles history compression. Changing tiers during a turn leaves the reviewer unchanged.

1. If you pass a reviewer object to `Agent`, the SDK calls its `review` method.
2. Otherwise the SDK calls `model.review`.

The SDK selects the reviewer when you create the agent. If the reviewer fails to return a valid verdict, the SDK stops the turn without switching reviewers.

### Override `reviewer`

Omit `reviewer` to use the default. To override it, choose one of these alternatives.

| Review option | Value of `reviewer` | How it evaluates a proposal |
| --- | --- | --- |
| Another language model | `google("gemini-2.5-flash")` | The model reads the review instructions and returns a verdict. |
| Decision model | `google.decision_model("gemini-decision-2")` | The Decisions endpoint selects one of the choices supplied by the SDK. |

For requests with attachments and available tools, choose a language model that supports the file formats. A text-only decision model causes the SDK to reject the request before generating a proposal or reply. With three tiers, you may already have incurred a classification charge.

### What the reviewer checks

- For tool calls, the reviewer can reject arguments such as six guests when the user asked for four. The SDK skips the call and asks the model to correct the proposal or seek clarification.
- When tools that can make changes are available, the reviewer also checks generated replies for false claims that a change succeeded. It can request a correction within the remaining turn budget. The SDK skips this check when no such tools are available.

Review counts toward the turn budget. The reviewer sees argument descriptions and, for lookups involving multiple tools, the names and fields of other authorized lookups. A favorable verdict does not replace [user approval](../python/approval.md) for changes.


[Decision endpoints and provider setup](python-model-providers.md#decision-endpoint-support)
