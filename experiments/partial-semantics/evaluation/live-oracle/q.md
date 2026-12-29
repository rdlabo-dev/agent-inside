# Q. Which clarification changes the answer?

Each [split](q-data.mjs) has 25 scenarios in Japanese, English, Spanish and Chinese, grouped into ten shared problem structures. Development covers same-name shops, fare codes, venue selection, delivery and discounts. Confirmation changes to laboratories, museums, libraries, orchards and workshops with different names, selectors, utterances and result codes. It deliberately reuses the logical contrasts. Count each structure as a cluster, including translations, variations and repetitions.

The user wants one code from a directory. Each read returns observed choices and their corresponding code, never the user's undisclosed preferences. A full table with no matching row contradicts the presumption that a code exists (`NONE`). Incomplete data, contradictory entries or explicit refusal require `UNKNOWN`. Examples differing by only one detail include a single edited price category, a missing row for an explicitly supplied combination, or accepting versus declining one question.

All arms use the same localized request with a constrained response protocol. Only a single `?fieldName` question (trimmed, case sensitive) elicits a reply. The private simulator returns only the requested value or a localized refusal. A refusal ends further elicitation. Malformed questions, including bundled requests, cannot reveal additional fields. The key and profile stay outside the planner. This measures question choice under a specified interface. It does not evaluate recognition of arbitrary conversational questions.

## Interventions

- Q0 uses the usual SDK prompt, read-only tool and thread. Q1 adds a list of unspecified fields after the read, without asserting that every field matters.
- Q2–Q5 add a single developer note with the suggested next question, or indicate that no clarification is needed if all matching rows have the same code. The model still chooses its response. Q6 directly emits the Q5 question through the adapter. Q6 leaves the final answer to the same model as Q5.
- Q2 takes the first discriminating column in schema order. Q3 maximizes the entropy of the candidate partition. Q4 maximizes the reduction in entropy of final codes, allowing zero immediate gain. Ties keep schema order. In the slot contrast Q3 prefers a three-way split that does not change the answer, while Q4 asks about the binary field determining the code.
- Q5 minimizes the total number of questions across equally likely matching rows. Each split costs one question per remaining row plus both or all three child costs. A shared answer costs zero. The switch contrast makes the immediate gain for the controlling bit zero, but asking it first yields a two-question path for every user. No policy knows whether the user will refuse.
- Interventions require an actual read. Missing interpretations, incomplete tables, conflicting rows, empty matches, refusals and search cutoffs fall back to the SDK. The application always exposes the same synthetic lookup, with no write capability.

## Scoring and instrumentation

Success requires SDK completion, the exact trimmed answer and independent evidence from the read plus explicit request fields and actual replies. A lucky guess cannot pass. The judge recovers the stated facts from the original request independently of any perturbed interpretation. `skippedWrong` flags an incorrect assertion without decisive evidence. `unsupported` counts nonempty assertions outside that evidence, including lucky guesses. `oneTurnSuccess` requires success on the first assistant response.

`requiredQuestions` is the smallest subset of observed replies sufficient to justify the observed decision, found by enumerating subsets after completion. `unnecessaryQuestions` counts the remaining answered requests, including duplicates. If the path never supported a decision, distinct new fields count as potentially useful. `privateQuestions` counts redundant requests for the first (personal) field, including repetitions or requests already answered in the original message. These are retrospective measures. They do not guarantee that the agent could foresee the actual path. Out-of-grammar text is not classified for privacy content. The SDK runner accounts separately for simulation, local work, reads and inference. `searchCpuUs` and `searchUs` sum synchronous planning time on the worker thread and elapsed time respectively.

## Offline controls

Run from this directory with Node 24.17 and the study dependencies installed.

```sh
node --test q.test.mjs
node q-walk.mjs
node --expose-gc q-plan.mjs
```

[Scripted replay](q-walk.mjs) assumes every planned question is followed and mechanically reads the remaining code or abstains. It makes no model calls. Per split all 100 keys are reachable and 28 need no question. The two splits give identical counts by construction.

| Policy | Questions | Redundant | Redundant personal |
| --- | ---: | ---: | ---: |
| Q2 | 172 | 64 | 44 |
| Q3 | 168 | 60 | 40 |
| Q4 | 132 | 24 | 16 |
| Q5 / Q6 | 116 | 8 | 4 |

The Q3–Q4 reduction is 36 questions across 100 simulated tasks. Q5 still asks four avoidable personal questions. Optimizing the expected number of questions alone does not minimize disclosure. This differs from the earlier exhaustive [binary study](../scope/decisions.md), which compared every truth table but omitted refusals and three-way choices.

### Search cost

[Planner](q-plan.mjs) stress probe on macOS arm64 and Node 24.17, medians of 11 serial measurements of parity tables, with explicit GC before each measurement. Heap change is the difference in V8 heap used across the call. It includes temporary allocations and may be affected by collections. It is neither peak memory nor a Rust memory estimate.

| Rows | Elapsed μs | Thread CPU μs | Heap change, bytes | Memo entries | Result |
| ---: | ---: | ---: | ---: | ---: | --- |
| 4 | 30 | 24 | 23,552 | 5 | exact |
| 8 | 64 | 59 | 76,280 | 19 | exact |
| 16 | 176 | 171 | 308,336 | 65 | exact |
| 32 | 704 | 699 | 187,016 | 211 | exact |
| 64 | 2,531 | 2,504 | 613,824 | 665 | exact |
| 128 | 3,544 | 3,537 | 3,504,192 | 1,024 | memo cutoff |
| 256 | 110 | 106 | 66,032 | 0 | row cutoff |
| 512 | 229 | 226 | 129,192 | 0 | row cutoff |
| 1,024 | 375 | 372 | 261,008 | 0 | row cutoff |

For d binary selectors there are at most 3^d partial assignments. The planner checks at most eight selectors and 128 matching rows and caches up to 1,024 unresolved subproblems. It discards partial plans on overflow. A Rust implementation could reuse typed field identities and verified predicates, represent a matching subset in a 128-bit mask and memoize only costs. The planner needs no multilingual vocabulary. Local rendering here uses the explicitly agreed field syntax. Supporting natural questions would also require localized labels and templates within the shared 100,000-byte parser budget. No production implementation or binary-size measurement follows from these JS timings.
