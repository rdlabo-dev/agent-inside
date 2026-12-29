# Live SDK path

Q, R, N, P and G7 run through [the same study adapter](sdk.mjs). The SDK
and runtime sources match `e0bbe3e6`, used in the earlier
[oracle study](../oracle/methods.md). Use the checkout's normal
[build](../../../../CONTRIBUTING.md#build-and-check) or set
`ORACLE_SDK` to an absolute path to that build's
`sdk/typescript/core/dist/index.js`. The adapter uses Node 24,
`@ai-sdk/openai` 4.0.141 and Zod 4.6.7. To check the path without
login or network access, run `node --test sdk.test.mjs` in this directory.

Each job creates a fresh `createAgent` and in-memory storage. The initial
question and any simulated follow-ups use one thread, the normal SDK
prompt and default five-step policy per question. A fifth unanswered
clarification stops the task as a failure. The fixture defines only read
tools. A read costs a simulated 30 ms. The adapter checks the output
schema preserves the entire value before treating it as evidence.
Synthetic data and answers are local to each job. The provider receives
the SDK request, with only the arm's stated transformations. A local
reply returns a synthetic assistant message through the provider adapter
with zero usage. It remains a step in the SDK and appears in subsequent
conversation history. No credentials go into the study adapter.

- `llmCalls` counts requests to the relay, `directCalls` counts local
  completions, `toolCalls` counts executions and `turns` counts user messages.
  The relay logs retries separately. Provider usage is charged once for
  each returned response, including failed tasks. Each completed SDK turn
  is checked against that usage. If transport fails, the error carries
  counts so far. Usage on requests without a response is unknown.
- `modelMs` includes waiting for the relay, `toolMs` counts overlapping
  service time once, and `localMs` includes agent setup, SDK work and
  `transformMs`. Their sum excludes the load generator's queue, grading
  and the separately measured simulator time (`simulationMs`). Real user
  response time is unobserved. The SDK uses non-streaming generation, so
  time to first token is unavailable.
- On multi-turn cases `byTurn` retains token and call counts for each
  turn. The main totals include all turns. Only read names, arguments
  and turn indices are kept in the returned read trace. Each service
  can regenerate the supplied values from its synthetic fixture.
