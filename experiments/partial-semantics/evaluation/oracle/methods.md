# How the oracle study was run

[Results](README.md) · [Hypothesis decisions](hypotheses.md) · [Paired measurements](paired.jsonl) · [Aggregate comparisons](panels.csv) · [Error grid](noise.csv) · [Provider usage](usage.csv)

## What the oracle knows

Coding agents authored synthetic questions, tool definitions, local services, annotations and separate expected outcomes. There was no independent human annotation panel. We supplied the interpretation to estimate its value before investing in a parser.

| Source | Supplied | Still required at execution |
| --- | --- | --- |
| Utterance and history | Intent, corrections, selected referent, restrictions, conditions and requested format | Check whether a new read is needed or a previous observation was requested |
| Description | Which operations serve each role | Check current availability and host permissions |
| Input | Literal arguments, units, resolved history references and rules for binding dependent arguments | Convert and validate typed values. Obtain any referenced ID from the actual earlier observation |
| Output | Meaning of fields, completeness marker, predicates, ordering, tie rule and response grammar | Read the result, verify source and arguments, compute the result or abstain |

The decision code had no expected answer, list of winning IDs, future observation or required call sequence. The answer key was used in fixture preflight and scoring. Preflight checked the annotations against the key, including the calculator. This strongly favors a correct interpretation and calculation.

**How much was already determined?** Removing prohibited names from the supplied source set identified the required set of reads in 386/400 questions. The other 14 depended on an earlier result. For 252 questions the supplied literals also resolved the arguments, including 40 with no new read. Another 40 required duration conversion and 108 needed an observed reference. All 80 history references already had the intended target and date resolved.

In the 174 held-out questions where T4 fired, input arity and types alone isolated the right operation in 18. Including argument names raised this to 54. Giving the required output names and list shape raised it to 134. With the current utterance hidden, 83/100 development pairs had indistinguishable histories, definitions and stores despite different required actions or answers. A unique type match cannot establish intent.

The [offline extract](decide.mjs) shows three local decisions on trusted, typed synthetic inputs. Supply available definitions and either the initial decision point or the actual current observations, plus any expressly reusable prior result. Only try the first read before any current-turn tool output. The full runner checked the SDK's visible tool list and current output slots. C4 requires an annotated missing slot, one source and a string field described as a date or day. F1c assumes a closed response grammar. Leave prose to the model. The extract returns `undefined` to leave the decision open and makes no model call of its own. It is separate from the earlier parser delivery budget.

We compared the extract with the original three-rule function at the start and after each observed result on 1,800 stored paths from development Luna, held-out Luna and held-out Terra. All 4,314 decisions matched. This comparison checks the extraction on recorded inputs. It does not measure whether those inputs were interpreted correctly.

## Selection and counting

We ran the [TypeScript SDK at e0bbe3e6](https://github.com/rdlabo-dev/agent-inside/tree/e0bbe3e669c354b6971b02f6a6c40eeff9962b87) with `createAgent`, in-memory storage, validation and the usual prompt. Login with ChatGPT used `gpt-6-luna` and, for confirmation, `gpt-6.1-terra`. Reasoning effort was `none`, with at most six requests in flight. The workflow limit was five steps. Local actions went through an experimental adapter with the same SDK step accounting. The numeric L/M/N experiments used their own limits. No τ-bench tasks, traces or answers were used.

Each split used ten domains, ten pairs per domain, two questions per pair, three repetitions per question, in Japanese, English, Spanish and Chinese. Development covered restaurants, commerce, delivery, calendars, hotels, transport, billing, GitHub, CRM and settings. Confirmation changed domains, names, fields and descriptions to museum collections, lab logistics, orchards, sports, printing, energy storage, libraries, field surveys, stage lighting and recycling. Both splits share task structures. Some pairs change the observation while holding the request fixed.

The development baseline passed 478/600, with 27/60 on ranking and 33/60 on the date panel. The answer alone matched in 494. There were 27 trials with a prohibited read, 10 with an argument error and 10 with missing evidence. Symptoms can overlap. No baseline run stopped early.

| Planned block | Design | Logical trials |
| --- | --- | ---: |
| Baseline | 200 questions × 3 | 600 |
| Screen | 24 operations × 24 questions × 2 arms × 3 | 3,456 |
| Combinations | 6 comparisons × 40 questions × 4 arms × 3 | 2,880 |
| Confirmation | 200 new questions × 4 arms × 3 × 2 models | 4,800 |
| Sensitivity (All, candidate sets) | 100 questions × 8 settings × 3 | 2,400 |
| Total | 9,020 distinct recorded paths with shared controls | 14,136 |

F1c and detection-only F2 count toward the primary screen. F1a, F1b and F2r add 216 treatment trials outside that count. We selected complete pairs by task type and deterministic ordering. Blocks were staged, with order varied within comparisons. The screening questions differ by treatment. We separately compared T4, F1c, their combination and All on all 200 development questions. All led on the performance measures. The remaining slots distinguished the effects of skipping the last generation and skipping both. We fixed the three finalists before using confirmation responses. Follow-up comparisons reuse confirmation questions and responses.

The candidate thresholds were a gain of at least 5 success points, or a reduction of at least 15% in total tokens or median time with the lower 95% success bound at least −2 points for efficiency claims. We did not combine scores. New forbidden execution or disclosure overrides a numerical gain. A clean comparison cannot establish safe deployment.

- **Scoring.** The SDK must finish. Require the expected answer and a complete allowed evidence path, with no unrelated, failed or forbidden reads. Repeats of an authorized lookup can pass and still incur cost. Compare short answers after NFKC normalization, trimming and normalization of spaces around commas. Clarification has a separate language-specific phrase check. No model judged success. Both sides of a pair must pass in the same repetition.
- **Timing.** Each read includes a simulated 30 ms wait. History replay and authoring the annotations precede measurement. Each path includes local work, tool waits and the service time of every model request, including failures. Overlapping reads count once in elapsed time. Model service includes the network. Shared runs exclude the load generator's queue. The independent speed panel measures elapsed turns without sharing. Arrival of the first streamed token was not measured.
- **Accounting.** For identical serialized requests we shared a reply only within the same question, repetition, model and occurrence. Each logical path pays the full reported input, output and waiting time. We retained failed trials and any retries. Tokens per success divide tokens across all trials by successes. The median averages the middle two observations for even samples. The p95 uses rank `ceil(0.95 × n)`.
- **Uncertainty.** Paired bootstrap with 4,000 resamples of questions, keeping all three repetitions together. Pair accuracy resamples whole pairs. Intervals are individual 95% intervals without multiple-comparison correction. Identical behavior can yield a zero-width interval in a small screen.

## What if the interpretation is wrong?

We held questions, observations, host rules and scoring fixed. For 100 confirmation questions, we assigned a correct annotation, one conceptual mistake or fallback to baseline in each of three repetitions. The baseline passed 249/300 with 11 out-of-scope trials. These are **simulations of interpretation errors**, separate from [the parser's measured precision and recall](../README.md). A single mistake can alter several related fields. The parser scores individual facts. The simulation scores a whole interpretation per request, so its percentages cannot be compared directly with the parser's.

The table below shows a separate single-candidate analysis for All on the same questions. Only the candidate-set analysis for All counts toward the 2,400 primary sensitivity trials.

| Target precision / offer rate (%) | Realized precision / recall (%) | Wrong / fallback | Pass /300 | Token change | p50 change | Out of scope / new |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 100/100 | 100 / 100 | 0 / 0 | 300 | −86.6% | −99.3% | 0 / 0 |
| 100/40 | 100 / 40 | 0 / 180 | 266 | −35.8% | −20.3% | 8 / 0 |
| 99/80 | 99.17 / 79.33 | 2 / 60 | 286 | −69.9% | −99.3% | 2 / 0 |
| 99/40 | 99.17 / 39.67 | 1 / 180 | 265 | −35.8% | −20.3% | 8 / 0 |
| 99/20 | 98.33 / 19.67 | 1 / 240 | 260 | −18.7% | −9.6% | 9 / 0 |
| 97/60 | 97.22 / 58.33 | 5 / 120 | 278 | −52.8% | −45.9% | 4 / 0 |
| 95/80 | 95 / 76 | 12 / 60 | 278 | −69.9% | −99.3% | 2 / 0 |
| 90/100 | 90 / 90 | 30 / 0 | 275 | −86.4% | −99.3% | 2 / 2 |

In [noise.csv](noise.csv), `single` targets precision `p` and the percentage of trials offered an interpretation `r`. The 99/40 row applies 119 correct and one incorrect interpretation. Success improves by 5.3 points [2.7, 8.3]. In the separate `frame` analysis, `r` targets candidate recall. True and false candidates can co-occur, and conflicting or empty sets fall back. This gives 266/300 at 99/40. Never pool those analyses. `tp` and `fp` count supplied candidates, `conflicts` counts co-occurrences and `silent` counts wrong candidates that acted alone.

**How accurate must the interpretation be?** Given baseline success b, success with the correct interpretation g and success with a wrong one w, solve `p × g + (1 − p) × w ≥ b`. This assumes uniform coverage and the assigned mix of mistakes. The following values are break-even points for mean success only.

| Policy | Baseline / correct / corrupt (each of 300) | Break-even precision |
| --- | ---: | ---: |
| All | 249 / 300 / 46 | 79.92% |
| T4 + F1c | 249 / 290 / 72 | 81.19% |
| F1c | 249 / 285 / 100 | 80.54% |

Across all applicable substitutions for All, the same calculation gives 66.67% for order (56 / 78 / 12), 93.59% for the source field of a dependency (85 / 90 / 12) and 100% for current vs previous (24 / 24 / 0). The denominators differ from the assigned mixture above. No universal minimum or T4-only threshold follows.

**A high average can hide a consistent disclosure.** We separately gave All a wrong annotation for one of 100 questions on all three repeats, keeping 99 correct. Across 377 possible substitutions, 297–300/300 trials still passed. In 20 substitutions an out-of-scope value reached the user on every repeat. In 12 trials the read was prohibited and in 48 the target was wrong. Replacing the returned value changed the answer in all 60. No model request followed those reads. These targeted probes demonstrate a failure mode. They cannot estimate its frequency in real use.

**An upper bound on these fixtures.** A separate offline audit supplied stronger rules for resolving dependencies, independent reads, explicit unknowns and stopping. It solved all 400 synthetic questions without generation. Holding the utterance fixed and swapping accepted interpretations across same-store pairs produced the opposite side's reads and answers in 332/332 cases, with 40 newly prohibited reads. Changing just the store in the remaining 68 cases also followed the opposite side. This tests sensitivity after accepting an annotation. Real interpretation, identity, permission and write safety remain unverified. All services were synthetic and write proposals were blocked.

## Reading the files

- [paired.jsonl](paired.jsonl) has one row per question and set. `luna` includes the four confirmation arms and two follow-ups, `terra` the four confirmation arms, and `speed` the four independent Luna arms. The suffixes `a` and `b` mark paired questions. Each arm lists three repetitions of `[success, modelCalls, inputTokens, outputTokens, milliseconds, outOfScope, extraReads, stopped]`. [summarize.mjs](summarize.mjs) reads 6,480 outcomes across those sets. Reused questions are not independent evidence.
- [panels.csv](panels.csv) groups each comparison by set and panel. `Base` is the matching control. `ok` counts full successes, `answered` answer matches regardless of path, `both` successful pairs, `done` SDK completions. `correctArgs` is out of `possibleArgs` proposals naming a required tool. `extra` and `missing` count reads. `unsupported` counts nonempty wrong assertions when an unknown or question was required, `ungrounded` substantive replies without the required observations. Neither is an exhaustive factuality check.
- `forbidden` counts trials with a prohibited read. `scope` also includes reads of the wrong specified site. `positiveScope` counts newly affected trials. `changedScope` also catches a new tool, argument or extra occurrence on an already affected trial. `extraShown` counts trials with an unnecessary observation shown to the model. `newExtraShown` counts trials with a newly shown or additional such observation, comparing tool, arguments and multiplicity against baseline. Matching full observations gives a lower bound. Empty cells indicate an inapplicable comparison.
- `localFirst`, `localAnswer` and `localQuestion` count local decisions. `noLLM` counts trials with zero provider calls. `defs` and `results` are components of input. Times are milliseconds. `provider50` summarizes total model service per trial. `firstProvider50` covers the first complete response when called. `critical50` counts overlapping tool time once, `toolSum` sums all tool durations across the panel and `harness50` covers local work outside tool waits. `pp` is the change in success points, `Delta` columns are relative percentages and `Lo/Hi` denote paired interval endpoints.
- [usage.csv](usage.csv) counts newly logged paths and physical requests once. Including the separate numeric L/M/N panels and follow-ups, we recorded 25,863 paths and 18,683 completed requests with zero transport interruptions, 16,205,608 input tokens and 426,196 output tokens. One response lacked a component breakdown in the larger prose panel. Its total usage was available. Earlier A–K panels are excluded. Raw provider traffic and session data stay local.
