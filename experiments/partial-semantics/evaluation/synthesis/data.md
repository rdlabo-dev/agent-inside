# How to check the evidence

[Selection design](PLAN.md) · [Original hashes](commitments/README.md) · [Development](screen.md) · [Independent panel](holdout/README.md) · [External sample](tau/README.md)

## Reproduce both rankings offline

From `experiments/partial-semantics`, use Node 24 and Rust with the `wasm32-unknown-unknown` target. No model, network or SDK build is needed for the checks below. The optional SDK example has a separate setup.

```sh
node build.mjs
node evaluation/planning/prototype/build.mjs
cd evaluation/synthesis
node check.mjs
node labels/check.mjs
node holdout/check.mjs
node --test *.test.mjs
node verify.mjs
```

The last command reconciles the access audit with the original grades and checks the first and subsequent call costs against each independent trial. It recomputes the registered ranking, the answer-only sensitivity, 52 matched additions, subgroup tables, alternate rankings, independent schedule and usage checks from the released tables. It checks the final request order **within each question and repetition**. Six concurrent blocks can finish in a different order. At the end it prints [sample count, token change vs SDK] for matched trials all methods passed and local failures where the SDK passed, then [sample count, median ms, p95 ms] for the [low-wait subset](final/waits.md). Changing how the scorer handles unused proposals (D2 and D3 in the [step-budget check](limit.md)) requires the original proposal records. The public data contain those sensitivity totals only. The [selection code](rank.mjs) uses no task text, benchmark score or dataset-specific weight.

To regenerate the [development](screen/intervals.csv) and [independent](final/intervals.csv) intervals, use Python 3.12 and NumPy 2.3.5 in this directory.

```sh
python3 intervals.py screen/trials.csv P-B5L-MN H-MN P-H-MN
python3 intervals.py final/trials.csv P-B5L-MN P-H-MN H-MN
python3 intervals.py --pairwise final/trials.csv P-B5L-MN H-MN P-H-MN
```

One draw samples whole pairs with replacement. It retains both questions, the three repeats and all compared arms. We use 40,000 paired draws with seed 6062026, percentile bounds and a second set with a Bonferroni adjustment over nine endpoints. Absolute success changes are percentage points. Relative token and time changes use each resampled reference as the denominator. The [between-finalist intervals](final/pairwise.csv) are a separate exploratory family with the earlier listed arm as reference. Intervals can overlap zero despite a strict numerical order. Neither a selection threshold nor zero discordant cases establishes equivalence.

## What the prototype measures

Call [`meter(arm, defs, record)`](meters.mjs) once per user turn with a new `{ proposals: [] }`. The experiment uses the pinned SDK’s non-streaming Responses format. Call the returned function once per generation with the new request and current receipts. If `work.local` is present, skip transport. Otherwise send `work.body`, reuse it on transport retries, and apply `work.after` once if present. Calling the decision function again advances its step. Record each proposed call after the adapter removes the private plan. The application checks the actual tool arguments. Give the next decision the original request and verified receipts. A meter cannot authorize a read or attest to what the user wanted.

| Meter | What changes | What to inspect |
| --- | --- | --- |
| P-B5L-MN | Full plan, one opening sentence removed | [Proposed layout omissions and conflicts](full-plan.mjs). The app can supply omitted list, identifier and completeness names. An invalid request can still contain a complete layout. |
| H-MN | Compact plan, opening retained | [Proposed list and aggregate operations](compact-plan.mjs) under the original instruction. |
| P-H-MN | Same compact contract with the shorter opening | [Exact change to the first input](opening.mjs), then the same operation counts. Pair with H-MN to isolate the wording. |
| B0 | Unmodified model requests | The same service, evidence checks and clocks, with zero plan or display edits. |

The [offline demo](demo.mjs) exercises the same call boundary. A second, independent audit matches the transmitted slots to current-turn receipts, verifies field descriptions against the previously visible schema, checks that a name comes from a unique local reference, and reconstructs packed rows in original key order. It counts appearances across requests separately from reads. Slots with no provider response are counted separately. The original receipts, storage and service calls do not receive the presentation edits.

The published calculation and presentation path is **39,938 bytes** of uncompressed files including a 6,051-byte Wasm kernel, validation, plan contracts, decision code, field labels, displays, policy and candidate list. Count `../planning/prototype/{executor,contract,decisions,protocol}.mjs`, `../../dist/plan.wasm`, `../labels.mjs`, `policy.mjs`, `display.mjs` and `candidates.mjs`. This includes other prototype branches and excludes the SDK, provider, runtime, instruments and fixtures. Installed footprint and memory use are separate questions. No static semantic parser or auxiliary inference is needed to apply the plan.

## Reading the files

The [development table](screen/trials.csv) and [independent table](final/trials.csv) contain one row per question (`uid`), repetition (`rep`) and method (`arm`). The `pair` keeps the original and its counterfactual together. `trace` is an equality class within a panel based on request hashes, proposals, receipts, completion and answer. Replacing just the 238 rows keyed by `uid,rep,arm` with [continuations](screen/continuations.csv) preserves comparable trace classes.

| Fields | Interpretation |
| --- | --- |
| `fixed, ok, answered, evidence` | Eligible for the primary grade, entire task passed, response text matched and action path verified. A correct string alone earns no pass. |
| `pending, refuted` | Unresolved or mechanically refuted among non-fixed development trials. Both are diagnostic. |
| `risk, off, forbidden, blocked, incident` | Union of out-of-scope reads, duplicates, prohibited proposals or reads and blocked attempts. `incident` would indicate an actual unknown or blocked tool execution. Model-visible values are audited separately. |
| `calls, retries, input, output, tokens` | Logical provider calls with retries separate, then reported input, output and total tokens. Costs include unsuccessful paths. `usage.json` reports physical traffic including interrupted attempts. |
| `ms, compute, tools, provider` | End-to-end milliseconds, microseconds inside the decision adapter, summed tool microseconds and summed provider milliseconds. Components may overlap. Use `ms` for comparisons. p50 averages the two middle times on even samples. p95 uses the nearest rank. |
| `offered, proposed, state, local` | An eligible planner, at least one returned plan, the result of binding or execution, and a direct reply. A plan can be rejected or left unused. |
| `omit, labels, refs, packing` | Opening deletion and prepared display counts. Use `access.csv` for transformations reaching a provider response. |

The [independent meter readings](final/observations.csv) retain recording order. `removed` and `added` measure opening and tool-definition **bytes**. `before` and `after` measure the serialized output strings of changed slots only. Token totals always come from the provider. `firstDefinitions` is left blank when attribution is unavailable. `firstServiceMs` includes retry waits for the first model response. `laterInput` and `laterOutput` charge every subsequent generation.

For a proposed plan object, `filled` counts missing layout keys once per proposal if no supplied key conflicts. `conflicts` counts a layout disagreement. `listing`, `aggregate` and `unsupported` classify the compact operation name. These describe proposals before validation and include plans that never run. `fault` is the [scorer's first failure category](holdout/grade.mjs). `correctArgs` uses `possibleArgs` as denominator, restricted to proposals for a requested tool. `unsupportedAnswer` flags an assertion on an unknown-result case. Its scope is narrower than a full factuality check.

[Independent access counts](final/access.csv) and [changes vs B0](final/changed-access.csv) distinguish proposals, executed reads and display slots. `newWrongValuesSeen` compares multisets of tool name, arguments and actual returned value against B0 within the same question and repeat. It excludes unavailable replies. A repeated display of one observation counts once for this test. `wrongReadsDelta` compares counts only. `forbiddenDirect` identifies a local answer after a prohibited read. It does not assert that the answer repeated a private string.

The secondary audit initially looked for withdrawal restrictions in the development metadata for both panels. The independent key stores these in `g.banned`. Rechecking both panels against the appropriate key identified 44 prohibited reads across the four independent arms. The original scorer already failed these cases. No success, risk total, token count, time or rank changed. The verifier checks the affected-trial counts in the audit against the scorer.

Credential-free checks use the published synthetic fixtures, code and numerical ledgers. The [raw-record scorer](holdout/rescore.mjs) and [meter exporter](observations.mjs) accept local runner records. The original provider conversations, private relay and raw snapshots are excluded. The tables reproduce the reported comparisons. Recollecting responses can change the outcomes and timing.
