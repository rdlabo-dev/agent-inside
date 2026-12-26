# Test a booking change offline

Does a second click on **Approve** create a second booking? Test that with the real agent, a local list of bookings and a model that always proposes four seats. The model reviewer accepts every proposal. Only the app can approve a write.

## Run the example

Copy the file for your language into a project with the SDK installed. The examples need no API key or network access at runtime.

| Example | Requirements | Run |
| --- | --- | --- |
| [TypeScript](../examples/typescript/testing.mts) | Node.js 24, `@agent-inside/core`, `ai` 7 and `zod` 4 | `node testing.mts` |
| [Python](../examples/python/testing.py) | Python 3.12 or later and `agent-inside` | `python testing.py` |

Both print `One booking for four` after the assertions pass. Each run uses fresh in-memory storage. For production recovery use [TypeScript storage](reference/typescript-storage.md) or [Python storage](reference/python-storage.md) scoped to the signed-in user and resource.

## What to check

1. A one-token budget stops the model before review. Without the limit, generation and review use 14 scripted tokens together. Recovering the pending offer by its preassigned thread ID makes zero model calls. Revoking access blocks approval. No booking exists yet.
2. The price increases from 20 to 25 per guest. Approving the old offer produces a new action ID and a total of 100. No booking exists yet.
3. Rejecting the revised offer leaves the list empty.
4. A fresh request is approved twice with the same action ID. Both calls report the same outcome and the list contains exactly one booking for four.

Use your own tool in place of `reserve`. Point its service at a test database and check the stored rows or service receipts after each decision. Keep the access check, input validation, preview and storage in the path. In the example, the app restores access before checking the updated price.

## Adapt the model

The TypeScript example uses `MockLanguageModelV4` from `ai/test`. Its `doGenerate` returns a tool call for generation and `accept` for review. Python implements [generate and review](reference/python-model-providers.md) directly. A scripted review checks the behavior of your app and the SDK. It cannot tell you whether a live model would select the right tool.

| Scenario | What to change | What to assert |
| --- | --- | --- |
| Availability lookup | Propose a read, then answer from the returned times. | Check the guest count. Keep private fields out of the model request. |
| Invalid model output | Omit the required guest count. | No write reaches the service. |
| Budget stop | Each scripted response reports seven tokens. Set `tokenBudget` or `token_budget` to one. | The next model step stops with `token_budget` and no booking. |
| Interrupted stream | Close the stream while the model is waiting, before approval. | No booking. After a claimed write, recover the outcome before retrying. |

The repository includes offline tests that run against both installed SDKs. After [setup](../CONTRIBUTING.md), run `npm run test:packages` to exercise the examples and these cases. Package installation requires network access.

| Scenario | TypeScript | Python |
| --- | --- | --- |
| Lookup through the app, chat and MCP | [lookup.mjs](../test/lookup.mjs) | [lookup.py](../test/lookup.py) |
| Conversation continuation | [thread.mjs](../test/thread.mjs) | [thread.py](../test/thread.py) |
| [Malformed model output](../test/cases.json) | [agent.mjs](../test/agent.mjs) | [agent.py](../test/agent.py) |
| Interrupted generation | [stream.mjs](../test/stream.mjs) | [stream.py](../test/stream.py) |

For a single function, start with the smaller [TypeScript](typescript/tools.md#test-a-tool) or [Python](python/tools.md#test-a-tool) tests.
