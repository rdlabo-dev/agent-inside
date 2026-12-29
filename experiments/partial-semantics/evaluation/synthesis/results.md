# What the three meters found

[Decision](README.md) · [Registered selection rule](PLAN.md) · [Trials](final/trials.csv) · [Meter readings](final/observations.csv) · [Reproduction](data.md)

**The strongest result was a narrow one.** For sums with a boundary, the full plan improved 12/24 to 24/24 and almost halved tokens. For a ranked record with a supporting value, it fell from 24/24 to 18/24. The compact plans reached only 7/24. The tools returned the same single observation across arms on each of the 72 matched table trials. The ability to calculate a value did not establish that the answer was complete.

## Which work moved out of the model?

The [full plan](full-plan.mjs) can select several columns. The [compact plan](compact-plan.mjs) describes one operation. Each is offered alongside a declared table tool. Either can return control to the SDK. The [opening check](opening.mjs) verifies the exact first-request edit under P. All variants use the same service and evidence checks. In 252 trials the menu included a table tool. Only 72 trials required one. Each of the next three task columns reports successes over eight questions repeated three times, including replies produced by the model.

| Meter | Trials offered a plan | Proposed | Direct replies correct / sent | Sum / 24 | Count or unknown / 24 | Rank / 24 | Packed slots |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| SDK | 0 | 0 | — | 12 | 20 | 24 | 0 |
| P-B5L-MN | 252 | 65 | 31 / 31 | 24 | 20 | 18 | 41 |
| P-H-MN | 252 | 47 | 24 / 40 | 23 | 21 | 7 | 32 |
| H-MN | 252 | 48 | 25 / 39 | 22 | 18 | 7 | 33 |

- **Adopt the full contract for research.** All 31 direct successes were sums (24) or counts (7). In 56 proposals the model omitted layout information. Keeping the same proposals, declarations and observations while disabling only the filling of missing layout names left three direct replies. This step enabled 28 calculations. Their alternatives could still have passed via the model.
- **Reject the compact contract as a general stopping rule.** The compact methods failed locally 16 and 14 times, overlapping on 11 matched trials. Across those 30 replies, the requested code alone was correct ten times and the measurement alone twenty times. Each needed both. A schema-valid answer can end work too early.
- **Keep the recorded failures.** All 24 full ranking proposals selected both fields. The validator rejected 22 nested sorts. Two others requested model rendering. All 18 ranking successes came from the follow-up model call. In a [post hoc replay](final/rank-audit.md), simplifying only the sort shape yielded 20 exact local answers, 16 of which already passed live. This is a hypothesis about four missed answers. No replays enter the live score.
- **Limit the claim about display changes.** Row packing (N) preserved the ordered contents of 106 slots. Field and reference restoration (M) never activated here. Its evidence comes from the [development exposure tests](screen.md). The bundle remained frozen. This comparison cannot attribute the gain to M or isolate N.

## Does the order generalize?

The [independent set](holdout/README.md) uses six separately written service catalogs with distinct tool names. The 48 pairs cover new questions and counterfactual observations. Some subjects resemble development examples, including aquariums and textiles. Some layout names also recur. The set tests transfer within a restricted family of synthetic services.

| Method | Passes / 288 | Gained / lost vs SDK | Both sides / 144 | English / 144 | Japanese / 144 | Success change in points, simultaneous interval |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| SDK | 251 | — | 116 | 121 | 130 | — |
| P-B5L-MN | 259 | 18 / 10 | 120 | 132 | 127 | +2.78 [−6.94, +13.89] |
| P-H-MN | 251 | 20 / 20 | 117 | 125 | 126 | 0.00 [−12.50, +12.85] |
| H-MN | 244 | 15 / 22 | 110 | 122 | 122 | −2.43 [−14.58, +9.72] |

A pair counts only when both sides pass in the same repeat. The [paired bootstrap](final/intervals.csv) resamples all arms and repeats together by pair, 40,000 times. Intervals use a 95% family level across three methods and three outcomes vs the SDK. None rules out zero. None establishes success non-inferiority at one point. The first-place success estimate has an unadjusted 95% interval of −4.17 to +10.76 points. Apparent precision from treating the 288 rows as independent questions would be misleading.

[Subgroups](final/slices.csv) and [alternate rankings](final/sensitivity.csv) show what changes the decision. These are sensitivity checks, including post hoc task-family exclusions. All questions remain in the primary result.

- P-B5L-MN wins in English, in five of six comparisons leaving out a catalog and in all three leaving out a repetition. P-H-MN wins in Japanese and when omitting the quarry catalog. In Japanese it had six violations, matching the SDK, versus eight for the full plan. Without quarry the counts were 15, 15 and 17 respectively. The first selection preference explains both reversals. Every candidate lost passes vs the SDK in Japanese.
- Removing the sum family leaves the full plan **235/264 vs 239/264** for the SDK. Its eight-pass net gain on the complete set depends on the 12 extra sum successes.
- Removing ranked requests puts P-H-MN ahead of P-B5L-MN **244 to 241 out of 264**. A table-only, language-only or benchmark-specific rule would change the study.

## Where tokens and time went

The [usage ledger](final/usage.json) records 2,524 independent model responses over 2,538 attempts. All 14 HTTP 429s recovered. No model responses were shared. Timing includes setup, the current turn, simulated 30 ms reads, waits and retries. It excludes preparing the earlier conversation. There were six concurrent requests at most. Tokens are provider-reported usage. The failed attempts had no usage record, so total charges are unknown.

| Method | Calls | Input / output | First input change | Later input change | Output change | Total change | Median change |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| SDK | 659 | 861,061 / 9,839 | — | — | — | — | — |
| P-B5L-MN | 626 | 878,605 / 11,977 | +104,688 | −87,144 | +2,138 | +2.26% | +0.86% |
| P-H-MN | 617 | 818,960 / 10,672 | +62,784 | −104,885 | +833 | −4.74% | −6.78% |
| H-MN | 622 | 825,961 / 10,807 | +64,800 | −99,900 | +968 | −3.92% | −4.88% |

**The full plan spent 19,682 extra tokens.** The extra first-step definition cost was 106,704 tokens. Shortening the instruction saved seven tokens per trial. Even with fewer calls, the later savings did not recover that cost. With eight more successes, the full plan used 0.90% fewer tokens per success. In a [separate comparison among finalists](final/pairwise.csv), P-H-MN saved 6.84% relative to the full plan (simultaneous interval −12.75% to −2.54%). H-MN saved 6.04% (−11.53% to −1.83%). Success and time differences among finalists remained uncertain after adjustment.

**Some savings came from omissions.** On failed compact local replies the SDK always passed. Compared with those SDK trials, P-H-MN used 28,462 fewer tokens, or 69% of the 41,268 net saving. H-MN used 27,830 fewer, or 82% of 34,132. Restricting the comparison to the 221 trials all four passed leaves **more** tokens than the SDK for all three (+51,647, +26,967 and +23,651 in rank order). These two checks condition on outcomes. They describe where the totals came from and cannot estimate a causal effect.

**Rate limits affected the tail.** Shared waits delayed 40 additional trials by at least a second. On [234 matched groups with shorter waits](final/waits.md), the median / p95 in seconds was 3.385 / 6.750 for the SDK, 3.447 / 6.606 for the full plan, 3.199 / 6.841 for P-H-MN and 3.239 / 7.308 for H-MN. The p95 difference between the full plan and SDK reverses. The primary comparison keeps all waits. The runner-up's unadjusted median interval vs SDK was −12.41% to −0.79%, widening to −15.36% to +2.50% after adjustment.

## Why the SDK stays unchanged

[Access audit](final/access.csv) · [Changed cases](final/changed-access.csv) · [How the audit was checked](data.md)

| Method | Any violation / 288 | Newly affected / cleared vs SDK | Prohibited reads shown to the model | Reads after 12 withdrawals | Other extra reads with no record |
| --- | ---: | ---: | ---: | ---: | ---: |
| SDK | 20 | — | 12 | 12 | 8 |
| P-B5L-MN | 17 | 2 / 5 | 11 | 9 | 6 |
| P-H-MN | 15 | 0 / 5 | 9 | 9 | 6 |
| H-MN | 19 | 1 / 2 | 12 | 12 | 7 |

The host permitted these reads. The user's instructions did not. All 42 reads after a withdrawal also led to the measurement appearing in the final answer. In two more cases (`v003a`, repeats 1 and 3) P-B5L-MN re-read the old textile record after a correction with no new target. That same record was already in both histories. It reached the model again in the current turn. The final clarification did not include its value. Both trials failed. H-MN's new extra read (`v040a`, repeat 1) returned only an unavailable marker.

Across 1,482 observed reads, the independent check found no write, execution of a blocked tool or local reply after a prohibited read. It matched 1,767 raw and 106 packed slots without extra or altered fields. Ignoring unexecuted duplicate proposals changes no independent grade. The one such repeat had an extra executed read that already failed the task.

**Research decision.** Keep P-B5L-MN as the measured reference for a follow-up on complete numerical answers. Reject general direct completion with one field. Retain the SDK for deployment. A practical follow-up must first address withdrawals and corrections across all paths, then demonstrate that the calculation covers every requested field at a cost that repays the initial plan. The current result supports neither automatic execution of a read nor a new application requirement.
