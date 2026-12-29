# Which hypotheses held up?

**The task determines what belongs in the harness.** A complete, fixed-format answer can often be computed locally. A request for explanation needs supporting observations. A missing required date calls for a question. The same transformation can help in one of these settings and hurt in another.

[Summary and example](README.md) · [Measurements](panels.csv) · [Scoring and limits](methods.md)

## Read the decisions

- **Test** means a candidate for a narrower experiment under the stated conditions. Residual failures and access risks still block general adoption.
- **Reject** means decline the tested implementation for its proposed use. A negative decision can follow from a regression, disclosure or an unfavorable cost tradeoff. It does not rule out other implementations.
- **Hold** indicates uncertain or conflicting evidence. **No exposure** means the rule never had a chance to act. **Diagnostic** means it measures a mismatch without attempting recovery.

We prioritized task success, then checked total tokens, elapsed service time and forbidden effects separately. See the [prespecified thresholds](methods.md#selection-and-counting). These are engineering decisions. A new forbidden read or disclosure rules out adoption even when a targeted follow-up is worth running. Intervals are descriptive and unadjusted for multiple comparisons.

## The 24 operations

F1 has three variants and F2 has two. The last row is a structure-only control. Each row uses a matched SDK baseline on the same questions and repeats. Positive percentages mean **more** tokens or **longer** time. The interval is for the change in success rate in percentage points. The last column includes separate checks when relevant.

- **72** means an operation-specific development screen of 24 questions × 3. These baselines vary by row. All 27 screened variants and their individual controls remain in [panels.csv](panels.csv).
- **600** means the entire Luna confirmation set. Only F1c, T4 + F1c and All were selected before seeing the confirmation results. Other comparisons on this set were follow-ups.
- **240** means the table subset. **180** means chains for A3 and Schema, dialogue for the other rows. These subsets overlap the 600 trials. Extra exposure counts compare the tool, arguments and number of observations sent against baseline. Matching whole observations gives a lower bound.

| Hypothesis | Success | 95% interval (pt) | Tokens | p50 | Decision and applicability |
| --- | ---: | ---: | ---: | ---: | --- |
| U1 · Normalize the current message (NFKC) | 53 → 56 / 72 | [−2.8, +12.5] | −1.2% | −1.1% | **Hold**. Small gain. Six trials still read outside scope, each with a changed target or arguments. Normalization does not establish intent. |
| U2 · Append the conditions | 57 → 64 / 72 | [−2.8, +22.2] | −3.1% | −7.4% | **Hold**. The interval spans a loss. The same conditions can instead drive a verified calculation. |
| U3 · Restate prohibitions | 51 → 56 / 72 | [−6.9, +22.2] | −4.0% | −5.9% | **Hold**. Prohibited reads fell from 8 to 0 here. Prompt text alone cannot enforce access. |
| U4 · Resolve corrections and compact history | 133 → 148 / 180 | [+2.8, +15.0] | −5.1% | 0.0% | **Test**. Keep the current instruction and any required receipt. Resolving the correct referent is assumed. |
| T1 · Show only related tools | 477 → 484 / 600 | [−2.3, +4.7] | −27.3% | +4.3% | **Reject**. One new out-of-scope trial. The lower success bound also missed −2 points despite token savings. |
| T2 · Remove prohibited tools | 133 → 159 / 180 | [+3.3, +26.1] | −31.7% | −2.6% | **Test**. Scope violations fell from 32 to 0, with 12 regressions. Requires a reliable prohibition and independent host checks. |
| T3 · Hide tools for no-read requests | 133 → 165 / 180 | [+8.3, +28.3] | −19.5% | −8.0% | **Test**. 32 → 0 scope violations and one regression. Activated on 60/180 trials involving previous-value requests or missing dates. |
| T4 · Propose the first unique read locally | 477 → 482 / 600 | [+0.2, +1.8] | −33.9% | −51.4% | **Test**. Use when the source, intent, arguments and current capability are known. Mainly an efficiency result. |
| A1 · Bind explicit literals | 56 → 54 / 72 | [−9.7, +2.8] | −2.3% | −19.5% | **Reject**. Faster, but three losses against one gain. A1 alone in the 120-trial T1 × A1 comparison sent new unnecessary values in 13 trials. |
| A2 · Bind converted minutes | 49 → 44 / 72 | [−16.7, +1.4] | −0.3% | −0.7% | **Reject**. Five newly exposed extra values. Keep arithmetic internal once the duration and field are certain. |
| A3 · Bind IDs from prior results | 171 → 169 / 180 | [−5.6, +2.2] | −1.6% | −14.5% | **Reject**. Output fell 43.5%, yet four trials sent new unnecessary values. See the separate linking test below. |
| A4 · Reject inconsistent calls before service | 133 → 148 / 180 | [+3.3, +14.4] | 0.0% | +0.2% | **Test**. Scope violations fell from 32 to 0. Only 14/30 missing-date trials succeeded. Rejection also needs recovery. |
| R1 · Restore disappeared field definitions | 53 → 53 / 72 | [0.0, 0.0] | 0.0% | 0.0% | **No exposure**. No definition disappeared in this screen. Earlier low-limit panels exercised the rule. |
| R2 · Append a verdict for each row | 173 → 191 / 240 | [+0.8, +14.6] | +1.7% | +3.3% | **Reject**. Four trials sent new unnecessary values. Comparison remains useful inside a verified answer. |
| R3 · Filter rows | 173 → 209 / 240 | [+7.1, +23.3] | −11.9% | +0.8% | **Test**. The development screen went the other way (52 → 45 of 72). One new unnecessary observation reached the model in the 120-trial combination panel with R3 alone. Retest only with verified predicate, units, scope and completeness. |
| R4 · Sort and take the top rows | 173 → 196 / 240 | [+3.8, +16.3] | +0.1% | +1.8% | **Reject**. Three trials sent new unnecessary values. Only truncate after filtering or with no filter. Keep sorting internal. |
| R5 · Append totals or counts | 173 → 180 / 240 | [−0.8, +7.1] | +0.5% | +3.4% | **Hold**. No clear gain, four trials sent new unnecessary values. Missing data, units and basis must be resolved first. |
| R6 · Project columns and deduplicate | 173 → 184 / 240 | [−2.5, +12.1] | −7.7% | +2.4% | **Hold**. Uncertain improvement, two trials sent new unnecessary values. Preserve proof of identity, meaning and completeness. |
| C1 · Reuse identical immutable reads | 64 → 64 / 72 | [0.0, 0.0] | 0.0% | 0.0% | **No exposure**. No cache hit. The SDK may stop a duplicate proposal before a service cache can help. |
| C2 · Parallelize independent joint proposals | 69 → 69 / 72 | [0.0, 0.0] | 0.0% | −0.6% | **Hold**. 57 trials used it. A 30 ms mock makes savings small relative to model time. Explicit dependencies still matter. |
| C3 · Hide tools once evidence is complete | 477 → 470 / 600 | [−5.0, +2.5] | −22.9% | +2.1% | **Reject**. 32 gains and 39 losses. Evidence sufficiency does not ensure that the model will return the right answer. |
| C4 · Ask for a missing date locally | 133 → 163 / 180 | [+8.3, +26.7] | −16.6% | −8.7% | **Test**. Recovered all 30 omissions. Two violations remained in other dialogue tasks. Missing dates were preidentified. |
| F1a · Append computed facts | 53 → 55 / 72 | [−5.6, +9.7] | +0.7% | −0.2% | **Hold**. Little evidence of a benefit here. Revisit for larger tables when prose is required. |
| F1b · Replace observations with computed facts | 53 → 20 / 72 | [−63.9, −26.4] | +11.3% | +19.1% | **Reject**. 35 losses and two gains. Nine trials sent new unnecessary values. The model could still seek more evidence. |
| F1c · Return the verified fixed answer | 477 → 563 / 600 | [+10.2, +18.8] | −43.6% | −36.4% | **Test**. The strongest individual success gain in the full Luna comparison. Requires a closed answer format and complete evidence. An independent run saw one new prohibited read. |
| F2 · Detect an answer mismatch | 51 → 51 / 72 | [0.0, 0.0] | 0.0% | 0.0% | **Diagnostic**. Compared 64 answers and flagged 19. Detection leaves the original response untouched. |
| F2r · Regenerate once after a mismatch | 51 → 56 / 72 | [0.0, +16.7] | +7.7% | +30.2% | **Reject**. 19 retries bought five net successes. Defer for latency-sensitive tasks. |
| Schema · Bind a unique field by name, type and description | 171 → 171 / 180 | [−1.7, +1.7] | −2.2% | −13.1% | **Reject**. One gain, one loss and a new unnecessary value sent. Matching structure alone cannot establish relevance. |

## Six combinations

Each comparison used 40 development questions × 3 repetitions in four conditions. For a left and a right block, the interaction in success points is the change with both minus the two individual changes. Each interval includes zero. A grouped block cannot identify a three-way interaction.

| Left × right | Base / left / right / both (each of 120) | Interaction in points [95% interval] | Tokens / p50 with both vs base | Interpretation |
| --- | ---: | ---: | ---: | --- |
| T1 × A1 | 92 / 97 / 81 / 91 | +4.2 [−9.2, +17.5] | −28.5% / −8.4% | Reject combined routing and binding. Adding A1 lost six net successes vs T1. |
| T4 × F1c | 105 / 105 / 117 / 117 | 0 [0, 0] | −81.6% / −99.2% | Test together. F1c accounted for the success gain. Combining saved more calls. Three independent speed trials changed out-of-scope targets or arguments. 81 turns used no model. |
| A3 × C2 | 117 / 114 / 117 / 114 | 0 [0, 0] | −2.6% / −18.9% | Reject as a path fix. All 120 answers matched but six paths failed and sent new unnecessary values. |
| R3 × (R4 + R6) | 76 / 84 / 96 / 91 | −10.8 [−29.2, +8.3] | −14.3% / +3.9% | Reject blanket reduction. It failed to transfer to held-out tables. |
| (R1 + R2) × F2r | 70 / 83 / 76 / 86 | −2.5 [−6.7, +0.8] | +16.6% / +6.1% | Hold. Regeneration added three net successes over the left block. |
| U4 × (C1 + C3) | 101 / 113 / 105 / 114 | −2.5 [−14.2, +10.0] | −36.8% / −0.3% | Test resolved references. Only one net gain over U4. No C1 hit. |

In an offline ablation of All, removing 15 switches together preserved the recorded paths in 1,800 trials across development Luna and confirmation Luna and Terra. U1, U2, T1, T4, A1, A3, C2, C4 and F1c remained. This is no proof of minimality. F1c still computes comparisons and ranks internally, and T4 still consumes resolved arguments and prohibitions. Removing model-facing transformations leaves those responsibilities in place.

## Does sending less always help?

**No.** On 240 held-out table trials, filtering alone moved 173 → 209. The full combination moved 173 → 172 vs baseline (47 gains, 48 losses). Adding ranking and projection to filtering alone moved 209 → 172 (16 gains, 53 losses). Tokens fell 15.1%, p50 rose 2.4% and one new unnecessary value was sent. The success interval [−12.1, +11.2 points] missed the efficiency guard. The projected rows omitted fields still required by the visible definition in 201 trials, including all 53 losses relative to filtering alone. Several interventions changed at once. That association cannot isolate the cause.

**A fixed answer.** On a separate matched development comparison with the first generation retained, 205 of 240 table trials had enough evidence for a calculation. The baseline passed 152 of the 205. Replacing the table with `{"verified":{"ids":[…]}}` or an aggregate passed 64. Closing the tools as well passed 128, changing both the visible definitions and the ability to read again. Returning the requested answer directly passed all 205. The remaining 35 trials yielded the same 18 successes in each arm. Overall, baseline → F1c went from 170 to 223 successes, 480,047 to 237,677 tokens and 3.789 to 1.980 s median.

**One sentence containing the requested codes.** Another 24 requests × 3 in four languages required short prose. Keeping T4 and C3 fixed left the final generation in every arm. We expanded six rows to 100 by adding 94 rows that could not change the correct selection.

| Evidence for the final model | Pass /72 at 6 rows | Pass /72 at 100 | IDs in order /72 at 100 | Tokens at 100 | p50 at 100 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Raw observation | 47 | 10 | 10 | 164,219 | 2.266 s |
| Raw plus computed facts | 56 | 65 | 66 | 165,505 | 2.275 s |
| Only selected top IDs and a completeness flag | 42 | 42 | 52 | 24,860 | 2.252 s |
| Ranked matches with supporting columns | 69 | 68 | 72 | 27,845 | 2.083 s |

Test the last option when a large, complete table must support a short sentence. Neither the selected rows nor the ID-only request body changed between the two sizes. This isolates what the model sees after reduction. It does not establish robustness to arbitrary added rows or measure explanation quality. It saved 83.0% of tokens. The interval for the median change [−18.4%, +1.2%] includes zero. The task, prompt and visible definitions differ from the fixed-answer comparison.

The prose checks cover IDs, order, evidence and form. They missed a top-two answer that implied only two matches existed when 49 qualified, and a claim of approval after a read. No approval occurred. Retain the distinction between a subset and the full set, and between an observed state and an action taken.

## Can the middle generation also go away?

**Only with a reliable dependency.** A3 fills a field after the model selects the next operation. An exploratory offline replay called Link also proposed the dependent read when an actual prior result supplied the required reference and its conditions held. It ran through the SDK with exact previously recorded replies for unchanged requests. Neither arm parallelized reads.

On Luna, adding Link to T4 + F1c + C4 changed 598 → 599 successes, 226 → 84 calls, 266,009 → 90,014 tokens and 390 → 531 model-free trials out of 600. It removed 140 middle calls and two more calls in one failed trial. Both arms made 829 reads. The unnecessary value outside chains remained. This was a replay with no fresh latency measurement.

Keep this as a research candidate **only when the app guarantees the relationship**. A separate All + Link probe deliberately swapped the source field. It retrieved unnecessary values on 48/54 held-out probes, including one prohibited read. A wrong target can still have a valid type. The stress test estimates no real-world error rate.

## What survived the earlier experiments?

These are separate [live panels A–K](../live.md) and [offline checks](../README.md). The new study used supplied interpretations. It cannot validate the parser or retroactively change the earlier results.

| Earlier hypothesis | Decision | Where it fits and where it breaks |
| --- | --- | --- |
| Restore a known field label | Test at definition loss | H improved 43 → 84/96, J 84 → 92/144 and K 23 → 39/48 at equal limits. All three used more total tokens. No consistent timing gain. It cannot enable a missing second lookup. |
| Send numerical conversions | Test with a known field and basis | On 72 fresh trials the plain result passed 31, conversions on both sides passed 51 and the verdict-rich version passed 52. The latter asserted answers in 9/15 unknown cases vs 4/15. Keep uncertainty visible. |
| Send the full semantic graph | Reject as a default | With definitions visible, F passed 58 vs 63/96 and used 365,241 vs 79,420 tokens. At limit one it helped (66 vs 15/96), so missing information matters. |
| Compress descriptions or remove tools from parser output | Reject | 15/39 descriptions lost facts. Filtering discarded 2/36 required tools. A supplied source role in T4 solves a different problem. |
| Compress history or check replies with partial facts alone | Reject | Saving 22 of 732 tokens accepted five incorrect summaries. A verifier decided 27/48 answers, three incorrectly. U4 assumes correct reference resolution. |
| Bind fields automatically with the prototype | Unresolved | The matcher abstained on 192/192 cases including 128 answerable ones. There is no precision estimate for accepted matches. |
| Rely on prompt wording to avoid forbidden reads | Reject as enforcement | Removing an instruction reduced prohibited reads from 11 to 3 of 36 in J. All K variants still read on 3/12 prohibited trials. |

In a separate numeric follow-up, keeping previously visible labels at a one-step limit raised success from 14 to 62/144 (L). On the same questions at five steps (N), labels never activated. Replacing already computed ID sets with fixed replies when possible changed 120 → 127/144 (L), 74 → 78/96 (M, fresh questions) and 123 → 124/144 (N). The clearest incremental benefit was efficiency, with 22.5%, 33.1% and 35.2% fewer tokens respectively. The read had already happened. These interventions could not prevent a prohibited lookup.
