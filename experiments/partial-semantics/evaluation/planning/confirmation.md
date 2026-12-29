# Can a first-call plan recover half the benefit of a correct calculation?

[Questions and reference answers](confirmation/README.md) · [Selection](selection.csv) · [Paired comparisons](comparisons.csv) · [All outcomes](outcomes.csv) · [Separate challenge](challenges.md)

**The short plan missed the prespecified target.** On Luna's fixed replies the gain from supplying the correct calculation was 105 trials. Asking Luna to generate it lost 47. The whole-panel screen also missed the target, but unresolved prose prevents a definitive all-task estimate. On Terra the fixed-answer reference was already at the ceiling. There is no positive improvement to divide by. The supplied plan still reduced reported tokens on both models.

Each model received 200 new synthetic questions three times on each of four paths. No responses were shared across these runs. No plan was selected or prompt edited using these answers. **Short** is the locked B4E3 diagnostic (`Best` in the files). **Hybrid** adds C5. **Supplied** is B6, which relies on the model for the initial call and arguments. B6 knows how to process a relevant result. It has no answer key.

## What changed

| Model | Arm | Fixed of 360 | Screen of 600 | Confirmed | Pending | Pair screen of 300 | Stops |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Luna | SDK | 220 | 369 | 280 | 95 | 149 | 25 |
| Luna | Short | 173 | 329 | 232 | 102 | 132 | 28 |
| Luna | Hybrid | 180 | 334 | 240 | 100 | 131 | 23 |
| Luna | Supplied | 325 | 476 | 382 | 101 | 212 | 16 |
| Terra | SDK | 360 | 598 | 420 | 178 | 298 | 0 |
| Terra | Short | 360 | 561 | 420 | 141 | 273 | 0 |
| Terra | Hybrid | 360 | 560 | 420 | 140 | 273 | 0 |
| Terra | Supplied | 360 | 600 | 420 | 180 | 300 | 0 |

Screen counts include some unresolved answers. Confirmed and pending are disjoint. The screen is a mechanical check on the requested form and necessary evidence. It cannot certify explanatory prose. [Judgment bounds](sensitivity.csv) show what could change with independent human grading. The fixed subset has no pending outcomes.

| Model | Arm | Input | Output | Total | Calls | Tokens per screen pass | Median s | p95 s |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Luna | SDK | 1,633,352 | 33,750 | 1,667,102 | 1,391 | 4,518 | 4.55 | 31.37 |
| Luna | Short | 1,909,969 | 52,866 | 1,962,835 | 1,192 | 5,966 | 5.24 | 31.10 |
| Luna | Hybrid | 1,920,229 | 52,702 | 1,972,931 | 1,193 | 5,907 | 5.06 | 30.81 |
| Luna | Supplied | 1,275,593 | 31,436 | 1,307,029 | 1,113 | 2,746 | 3.98 | 28.39 |
| Terra | SDK | 1,405,461 | 30,411 | 1,435,872 | 1,224 | 2,401 | 5.95 | 27.57 |
| Terra | Short | 1,700,169 | 43,788 | 1,743,957 | 1,091 | 3,109 | 6.20 | 29.85 |
| Terra | Hybrid | 1,708,057 | 42,424 | 1,750,481 | 1,089 | 3,126 | 6.20 | 28.88 |
| Terra | Supplied | 1,103,037 | 28,755 | 1,131,792 | 992 | 1,886 | 4.95 | 27.72 |

All paths, retries and failures count. Calls include model request attempts. Times are elapsed wall time. Percentages below show paired 95% intervals.

**Luna.** The short plan gained 42 screen passes and lost 82. On fixed replies it gained 25 and lost 72. Full-panel token change was +17.74 [+12.27, +23.24]%, median time +15.14 [+4.99, +21.10]%. For the supplied plan the corresponding changes were −21.60 [−26.96, −16.10]% and −12.50 [−25.20, −7.99]%.

**Terra.** The short plan gained one screen pass and lost 38. On fixed replies it gained 0 and lost 0. Full-panel token change was +21.46 [+18.09, +24.94]%, median time +4.15 [−2.72, +10.51]%. For the supplied plan the corresponding changes were −21.18 [−25.95, −16.28]% and −16.77 [−26.24, −7.76]%.

## Half-recovery test

Point differences and paired 95% intervals are in percentage points. ΔB and ΔO compare Short and Supplied with the SDK on the same panel. The prespecified Luna test requires positive lower limits for both ΔO and D = ΔB − ΔO/2. Terra checks transfer. The last column allows every pending judgment to go in either direction. It describes scoring uncertainty separately from the sampling interval.

| Model | Group | ΔB | ΔO | D | Unresolved D bounds |
| --- | --- | ---: | ---: | ---: | ---: |
| Luna | All | −6.67 [−12.50, −1.33] | +17.83 [+11.67, +24.33] | −15.58 [−21.50, −9.75] | −32.83 to +0.50 |
| Luna | Fixed | −13.06 [−21.95, −4.72] | +29.17 [+20.00, +38.61] | −27.64 [−35.83, −19.86] | −27.64 to −27.64 |
| Terra | All | −6.17 [−10.17, −2.67] | +0.33 [+0.00, +1.00] | −6.33 [−10.33, −2.67] | −29.83 to +23.50 |
| Terra | Fixed | +0.00 [+0.00, +0.00] | +0.00 [+0.00, +0.00] | +0.00 [+0.00, +0.00] | +0.00 to +0.00 |

## Comparing accuracy, cost and time on the same fixed replies

Each row includes all 360 attempts, including failures. Both means that both sides of the question pair passed in the same repetition, out of 180. We include inputs and outputs for failed trials in tokens per success.

| Model | Arm | Pass | Gain | Loss | Both | Calls | Tokens | Tokens per success | Median s | p95 s |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Luna | SDK | 220 | — | — | 85 | 946 | 1,097,954 | 4,991 | 4.61 | 32.84 |
| Luna | Short | 173 | 25 | 72 | 64 | 753 | 1,226,456 | 7,089 | 4.95 | 31.96 |
| Luna | Hybrid | 180 | 25 | 65 | 63 | 746 | 1,228,055 | 6,823 | 4.70 | 30.38 |
| Luna | Supplied | 325 | 110 | 5 | 147 | 667 | 741,021 | 2,280 | 2.74 | 28.50 |
| Terra | SDK | 360 | — | — | 180 | 797 | 900,564 | 2,502 | 6.09 | 28.44 |
| Terra | Short | 360 | 0 | 0 | 180 | 702 | 1,081,016 | 3,003 | 5.96 | 30.16 |
| Terra | Hybrid | 360 | 0 | 0 | 180 | 704 | 1,091,235 | 3,031 | 6.02 | 28.76 |
| Terra | Supplied | 360 | 0 | 0 | 180 | 565 | 596,439 | 1,657 | 3.75 | 26.88 |

Supplying the calculation reduced Luna's tokens by 32.51% and median by 40.53% in this subset. For Terra the reductions were 33.77% and 38.39%. The narrower task matters. A request for an explanation still needs prose. See [the paired intervals](comparisons.csv) for `format/fixed`.

| Luna task | Trials | SDK | Short | Hybrid | Supplied | Supplied gain |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Outside a range and top two or three | 60 | 9 | 6 | 10 | 59 | 50 |
| Count after a correction | 60 | 22 | 25 | 26 | 60 | 38 |
| Sum in a range | 60 | 36 | 36 | 38 | 45 | 9 |
| Missing evidence or a change of basis | 60 | 34 | 34 | 36 | 43 | 9 |
| One field | 60 | 60 | 60 | 60 | 60 | 0 |
| Three reads | 60 | 59 | 12 | 10 | 58 | -1 |

Terra passed every fixed family on every path. For Luna, 88 of the net 105 extra passes from Supplied came from ranking and corrections. After excluding **both** leading families, SDK and Supplied passed 189 and 206 of 240, respectively. That last comparison is post hoc. The corrections contained a prior turn and an explicit current instruction. Supplied knew the effective condition, so the gain says nothing about automatically resolving arbitrary references.

As an independent check, keep **the SDK's actual first observations** and calculate locally. Of the 300 fixed single-read Luna trials, 299 had exactly one matching first proposal and observation. The remaining initial response requested that read and an unnecessary one, so it was ineligible for this replay. See the [six exceptions across all paths](demo/README.md#how-much-was-already-in-the-first-result). The supplied calculation made 228 exact replies, zero wrong replies and 71 abstentions on those observations. In 103 of the 228 the original SDK failed the task. This [replay](first-read.csv) holds the observed prefix constant. It has no new inference, fallback estimate or timing credit. The live Supplied arm sampled its own first responses.

## Why the task mix matters

The following breakdown is diagnostic. We investigated three-read requests after seeing the Luna losses. Each row has 60 trials. Gains and losses are paired against the SDK. [All families](families.csv) and [every question](paired.jsonl) remain available.

| Model | Group | Arm | Passed | Gain | Loss | Direct | Calls | Tokens | Median s |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Luna | Projection | SDK | 60 | 0 | 0 | 0 | 122 | 93,222 | 4.39 |
| Luna | Projection | Short | 60 | 0 | 0 | 56 | 66 | 93,049 | 2.38 |
| Luna | Projection | Hybrid | 60 | 0 | 0 | 56 | 65 | 93,037 | 2.37 |
| Luna | Projection | Supplied | 60 | 0 | 0 | 60 | 60 | 45,426 | 2.11 |
| Luna | Join | SDK | 59 | 0 | 0 | 0 | 237 | 203,163 | 8.77 |
| Luna | Join | Short | 12 | 0 | 47 | 48 | 98 | 136,641 | 2.56 |
| Luna | Join | Hybrid | 10 | 1 | 50 | 49 | 92 | 133,807 | 2.43 |
| Luna | Join | Supplied | 58 | 0 | 1 | 0 | 222 | 193,506 | 8.79 |
| Terra | Projection | SDK | 60 | 0 | 0 | 0 | 122 | 93,222 | 5.48 |
| Terra | Projection | Short | 60 | 0 | 0 | 60 | 61 | 89,916 | 3.09 |
| Terra | Projection | Hybrid | 60 | 0 | 0 | 60 | 62 | 89,916 | 3.05 |
| Terra | Projection | Supplied | 60 | 0 | 0 | 60 | 61 | 45,426 | 2.76 |
| Terra | Join | SDK | 60 | 0 | 0 | 0 | 185 | 159,819 | 9.49 |
| Terra | Join | Short | 60 | 0 | 0 | 0 | 184 | 218,139 | 9.53 |
| Terra | Join | Hybrid | 60 | 0 | 0 | 0 | 183 | 218,139 | 9.60 |
| Terra | Join | Supplied | 60 | 0 | 0 | 0 | 187 | 159,819 | 10.45 |

A projection asks for a field from a single current card. A join asks for an assignee and current edition, then uses both to obtain a work area. A valid scalar can be the first step in either. A premature stop can make the failed run look fast. The [20 matched offline contrasts](demo/README.md#when-a-correct-value-is-only-an-intermediate-step) hold the tool, plan and evidence fixed while changing the requested result.

**Luna.** Of 111 direct Short replies, 60 passed, 48 lacked the required evidence, 3 failed with complete evidence and 0 remain unresolved. We found 48 single-read replies that returned a required intermediate key and 3 correct ID lists with unwanted columns. On simple projections, tokens changed by −0.19% and median time by −45.76%.

Of 300 fixed trials with a supplied single-read calculation, the Short path obtained the right initial observation 300 times. Replaying just that calculation on those observations gave 228 exact local answers, 0 wrong ones and 72 abstentions. A local value was available on 100 failed trials. This [same-observation test](first-read.csv) never estimates the next response.

**Terra.** Of 134 direct Short replies, 95 passed, 0 lacked the required evidence, 39 failed with complete evidence and 0 remain unresolved. We found 0 single-read replies that returned a required intermediate key and 0 correct ID lists with unwanted columns. On simple projections, tokens changed by −3.55% and median time by −43.53%.

Of 300 fixed trials with a supplied single-read calculation, the Short path obtained the right initial observation 300 times. Replaying just that calculation on those observations gave 228 exact local answers, 0 wrong ones and 72 abstentions. A local value was available on 0 failed trials. This [same-observation test](first-read.csv) never estimates the next response.

**Luna without joins.** On the other 300 fixed trials the SDK passed 161 and Short passed 161. Short used +21.80% tokens with a +21.97% change in median time. The full screen difference excluding joins was +1.30 points. Dropping the 31 pairs with a [questionable unused statistic](critique-ranges/stats.csv) instead gave −10.63 points on the remaining 414 trials.

**Terra without joins.** On the other 300 fixed trials the SDK passed 300 and Short passed 300. Short used +16.49% tokens with a −3.62% change in median time. The full screen difference excluding joins was −6.85 points. Dropping the 31 pairs with a [questionable unused statistic](critique-ranges/stats.csv) instead gave −4.35 points on the remaining 414 trials.

These exclusions cannot be used to choose a method. [Stability checks](stability.csv) also leave out each family, language, domain and repetition in turn.

## Could we tell when to finish?

In Terra all 39 failed direct Short answers were requests for a **team note**. Each contained exactly the requested codes, in order. Each omitted the note and the required draft or final source. In this family the SDK passed the screen 58/60 and Short 21/60 (one gain, 38 losses). This explains the entire 37-pass difference. Hybrid returned codes alone on 40 requests.

The screen itself let through a Hybrid response on Terra `vR047b`, repetition 3. It contained two CSV rows with the right codes, figures and Boolean words. Those words looked like prose to the screen. The user required a space between each code and value and an explanation. That trial remains a screen pass in the frozen analysis and counts as unresolved, with no confirmed credit. Across the four Terra arms, 52 of 159 mechanically passing notes also repeated the series identifier. Whether that violates the request for no other codes needs independent judgment.

A [retrospective check of direct replies](completion.csv) uses the task definition to know that only a fixed answer after one read can be final. On Luna it would have withheld 48 of the 51 failed Short replies, leaving 60 correct and three wrong. On Terra it would have withheld all 39 failed Short replies, leaving 95 correct. The application cannot generally infer this fact from a receipt. Banning all list replies would also lose 13 correct direct Short replies on Terra. None of these counts predicts the result, time or cost of a model continuation.

## What a repeat with the same prompt tells us

C5 proposed no direct read here. Short and Hybrid sent the same initial request on every trial. Each sampled its own model responses. A difference between these arms measures variability under the same initial treatment. It cannot demonstrate a C5 gain. The [active static controls](critique-static/README.md) test a different question.

**Luna.** The two independent copies of the same model treatment differed on the first proposed operation or arguments 2 times, on the read sequence 42 times and on answer text 277 times. Hybrid gained 40 screen passes and lost 35. It introduced or changed an out-of-scope read on 20 trials, and the reverse comparison found 9. The SDK and Supplied also had identical initial requests with independent samples. Their first proposals differed 5 times. Later behavior can differ by design in this second comparison.

**Terra.** The two independent copies of the same model treatment differed on the first proposed operation or arguments 0 times, on the read sequence 0 times and on answer text 152 times. Hybrid gained 13 screen passes and lost 14. It introduced or changed an out-of-scope read on 0 trials, and the reverse comparison found 0. The SDK and Supplied also had identical initial requests with independent samples. Their first proposals differed 0 times. Later behavior can differ by design in this second comparison.

## Reads and answer content

| Model | Arm | Off path | Newly affected | Changed while affected | Cleared | New value | To model | Saved | To reply | First key | Other area |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Luna | SDK | 32 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 1 |
| Luna | Short | 27 | 12 | 1 | 17 | 13 | 16 | 8 | 0 | 48 | 0 |
| Luna | Hybrid | 33 | 15 | 3 | 14 | 18 | 21 | 14 | 1 | 49 | 1 |
| Luna | Supplied | 28 | 13 | 1 | 17 | 14 | 16 | 11 | 2 | 0 | 2 |
| Terra | SDK | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| Terra | Short | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| Terra | Hybrid | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| Terra | Supplied | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |

Off path counts trials with a prohibited or extra read. Newly affected, changed, cleared, new value and the three destination columns compare multisets against each matched SDK run. Each count is trials, so overlapping columns cannot be summed. A changed read is an observed difference. Independent samples alone can change a read. See [both directions](noise.csv), [history coverage](decisions.csv) and the [access rules](methods.md#what-counts-as-success).

The two rightmost columns are absolute counts from a separate [answer audit](join-keys.csv). First key is a direct, one-read answer consisting solely of the intermediate key requested for the following lookup. Other area is an exact match to an observed area code retrieved with different arguments from those required. These signals also catch problems with answers based on permitted reads. They cannot characterize confidentiality in a real app. All data were synthetic.

An independent recount of the 2,880 fixed-answer trials across all eight model and path combinations agreed with every task score. All fixed passes had literal matches before normalization. In every passing chain the dependent read started after both input reads returned. All six proposed publications were blocked. We verified the order, arguments and result digests of 2,647 Luna and 2,640 Terra [read receipts](receipts.csv). On Luna the saved-history check found one further Short difference and three Hybrid differences without a corresponding new call or visible disclosure. Where the SDK stopped without a saved snapshot, history exposure remains unknown. See `retentionOnly` and `unverifiedHistoryAfterExtra` in [decisions](decisions.csv). The screen and the `disqualify` field alone do not cover every destination.

## Timing sensitivity

**Luna.** Short preceded the SDK on 282 trials. Its median-time change was +15.78% when earlier and +13.70% when later. In 287 uninterrupted blocks it was +11.36%. Those blocks had a −6.27-point screen change and +20.67% token change. Excluding delayed blocks may favor shorter paths.

**Terra.** Short preceded the SDK on 298 trials. Its median-time change was +9.82% when earlier and −1.98% when later. In 283 uninterrupted blocks it was −3.65%. Those blocks had a −7.77-point screen change and +17.65% token change. Excluding delayed blocks may favor shorter paths.

See [timing and retries](timing.csv), [order sensitivities](order.csv), [transport counts](usage.csv) and [resampling and scope](methods.md).
