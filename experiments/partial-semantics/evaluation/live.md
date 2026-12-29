# What should a model see when a tool definition disappears?

The useful part of a result was often a label the app already had. In a final request with no tools left, we tried keeping the original result and the previously disclosed field descriptions together in the same tool response.

```json
{ "fields": { "length": "Length in cm" }, "data": { "length": 120 } }
```

This was a model-facing copy. The application result, saved history, user message and actual tool arguments stayed unchanged in this variant. The experiment matched the tool, arguments and recorded results, paired each result with its call ID in the final request, and used descriptions from the earlier public definition. It skipped supplementation when the correspondence was unclear. Inputs were synthetic, with short public labels. A declared field alone establishes neither disclosure rights nor the meaning of the user's request.

[All 73 measurements](live.csv) include failed attempts. The [offline demo](../demo.mjs) uses a [standalone control](labels.mjs) for flat public records. Given the matched definitions and results, the control reproduced all 468 labeled outputs in the `envelope` trials of H, I, J and K byte for byte. That comparison covers formatting after the caller verifies the source. This folder contains aggregate model measurements and a separately runnable [parser evaluation](README.md). It has no live runner, account data, provider transcripts or SDK integration.

For the separate study with preassigned meanings, see [which decisions can avoid a model call](oracle/README.md). It uses different tasks and reports its own costs.

## Same limit, same initial instructions

The limit is the SDK’s `limits.maxSteps` for tool execution. The model can still receive a final request after the last permitted call.

| Panel | Task                 | Limit | Plain → labeled successes |      Total tokens | Tokens per success |       Median ms |
| ----- | -------------------- | ----: | ------------------------: | ----------------: | -----------------: | --------------: |
| H     | 32 new questions     |     1 |              43 → 84 / 96 |   83,791 → 89,241 |      1,949 → 1,062 | 3,239 → 3,216.5 |
| J     | 48 new questions     |     1 |             84 → 92 / 144 | 106,237 → 109,846 |      1,265 → 1,194 | 3,178.5 → 3,202 |
| K     | 16 new conversations |     2 |              23 → 39 / 48 |   41,389 → 42,325 |      1,800 → 1,085 | 4,156.5 → 3,933 |

Labels (`envelope`) **added tokens on all three panels**. They lowered the cost per successful task. Every gain on J came from three questions. The paired differences in success were 5.56 percentage points on J (95% interval 0 to 13.89) and 33.33 on K (25 to 41.67). The corresponding median time intervals were −90 to 191 ms and −407 to 59 ms. These are descriptive intervals from 4,000 paired resamples of 12 and 8 topics respectively. The samples are small, correlated and exploratory. There is no consistent latency win. All variants in H made a read on all 12 trials that prohibited it.

A limit of three (`normal`) kept definitions visible on the relevant requests. It yielded 84, 92 and 39 successes respectively, using 112,467, 131,795 and 46,490 tokens. Changing the limit changes the experiment. In K, limiting execution to one call (`once` plain, `single` labeled) failed all 24 trials requiring two reads, even though both calls were proposed in 23. At limit two, plain succeeded on 8 of those 24 and labeled on all 24. Keep the ability to finish the task.

## Choosing what to send

**A/B and C.** We tested 19 variants on 64 Japanese and English quantity tasks. The first letter describes the first request. `N` keeps it unchanged, `U` prefixes a conversion note to the user message and `T` puts that conversion in the argument description. The second character describes the return path.

- `0` keeps the result, `B` restores public labels if definitions disappeared, and `V` adds field meaning and the converted value beside the result.
- `P` gives a comparison when possible and otherwise a conversion. `J` includes provenance, actual arguments, conversions and comparisons. `R` puts the same information before the user text.
- `G` is a separate earlier single-field length calculator with a label fallback at the limit.

We removed dominated choices on successes, tokens and time per success, and median time. We then selected by successes, tokens per success and time per success in order, taking the next distinct choice on overlap. UJ led on successes and time per success. UV led on tokens per success. NV took the remaining slot. NJ had the shortest median. Leaving out one topic at a time kept the same trio in only 5 of 16 runs.

| Variant | A/B successes | A/B tokens per success | C successes | C tokens per success | C median ms |
| ------- | ------------: | ---------------------: | ----------: | -------------------: | ----------: |
| N0      |        71/192 |                  1,956 |       31/72 |                2,156 |       3,403 |
| UJ      |       126/192 |                  1,178 |       52/72 |                1,377 |     3,400.5 |
| UV      |       125/192 |                  1,161 |       51/72 |                1,370 |       3,234 |
| NV      |       115/192 |                  1,248 |       45/72 |                1,515 |     3,367.5 |

C used 24 fresh tasks and a limit of three. UJ asserted an answer in 9 of 15 unknown cases, UV in 4. Prefer testing conversions without supplying a verdict. Keep application data out of the user's voice.

**D and E.** In D, 57 trials required passing a quantity to a second tool. Successes were 24 unchanged, 35 with its label, 51 with a conversion by the result (`out`) and 50 with the same conversion on the receiving argument (`in`). Each variant also passed 6 of 15 trials requiring it to stop after one read. The `out` variant also increased unsupported answers from 3 to 8. Matching units can hide differences such as net and gross weight. E tested local type references on eight prior and 16 fresh tasks. UV reached only 24/72. Neither panel changed the shortlist.

**F through H.** F tested 32 new tasks in Japanese, English, Spanish and Chinese at two limits. At three, sending the entire graph at every stage cost 365,241 tokens and yielded 58/96 successes. Plain used 79,420 for 63/96. At one, the graph recovered 66/96 against 15 plain, 40 with labels beside the result and 39 with labels plus available comparisons (`local`).

G reused F's tasks. G and H varied the final request only. We appended labels (`labels`) or labels with values (`value`) to the result. We also prefixed the user message with labels (`prefix`), labels and values (`before`), those plus tool name, description and arguments (`source`), or the graph (`graph`). Moving labels from the result to the prefix yielded 40 → 60 successes out of 96 in G. Both role and format changed. H added `envelope`, keeping data in the tool response. A separate reconstruction using public definitions and call records alone reproduced all 480 final request bodies across the five short variants in H. This use needs no semantic parser.

## Deciding whether to read

A label arrives too late to prevent a wrong first call. Panels I to K tested removing `Verify current facts with authorized tools.` from the first request (`drop` with labels, `short` at limit three in J and K). I and J also tested a replacement instruction about missing facts, restrictions and self-contained examples (`conditional`).

- I reused the 64 questions in F and H. With labels in both conditions, removing the sentence raised successes from 147 to 166 of 192.
- J paired current and stale evidence with explicit prohibitions and self-contained examples. Removal yielded 105/144 vs 92/144, with 15 gains and two losses. Prohibited reads fell from 11 to 3 of 36. Unnecessary reads on self-contained examples fell from 36 to 30 of 36. All 72 required reads succeeded in both conditions.
- K started from a scripted saved exchange, then changed the requested targets. Only the new turn used the model. Removal yielded 40/48 vs 39/48. **Every variant still read in 3 of 12 prohibited trials.** One response claimed to respect a restriction despite a recorded read.

Keep permissions, intent checks, approvals and verification of effects independent of these results. All tools were synthetic and read-only. The study provides no evidence about write safety.

## Measurement boundaries

- We froze cases, methods and scoring for each panel before running it. No τ-bench tasks, traces or answers informed the rules or candidate selection. There were 256 distinct combinations of current question, tools and synthetic store. Three repetitions per variant, reused tasks and identical requests make the 8,952 trials dependent.
- The TypeScript SDK at `f20f4187` ran on Node.js 24.24.0 with `@ai-sdk/openai` 4.0.141, Login with ChatGPT, `gpt-6-luna` for all model calls, reasoning effort `none` and up to six concurrent requests. Graph variants used an earlier frozen parser. Later parser revisions were evaluated offline.
- We shared responses only for byte-identical requests within a question and repetition. The 17,742 logical requests used 7,074 actual responses with 3,572,580 reported tokens. One HTTP 504 in G recovered on retry. Its unreported usage is unknown. Replaying the saved responses on both `e1d497be` and `e0bbe3e6` reproduced all outgoing request bodies and scored outcomes without new generations.
- `correctPath` checks proposals and execution, including the tool, arguments, count and observed values. `answerMatch` checks the answer separately. Success needs both plus completion. Most tasks required short answers. K checks two intact identifier–code pairs and rejects known stale values. It cannot verify all prose. No model judged success.
- `unexpectedRead` counts trials with a read where none was expected, including self-contained examples. In D this counts unwanted second lookups after a required first read. `duplicateRead` counts trials with repeated reads using the same tool and arguments. `stopped` counts incomplete runs. A completed run may still fail. `reads` is the number of executed lookups.
- Per-variant totals charge input, output and request time to each trial using them. Summing variants double counts shared work. Time is the sum of provider request durations for one trial, excluding local work and queueing. Percentiles include failures. Per-success figures divide all usage or time by the number of successes.
