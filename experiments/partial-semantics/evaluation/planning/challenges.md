# Can a narrower contract make planning worthwhile?

[Primary study](confirmation.md) · [Frozen plan](critique-plan.md) · [Scoring and timing addendum](critique-addendum.md) · [Cases](counterpanel/README.md) · [Commitments](commitments/README.md)

**Table planning can help. The two models benefited from different plan formats.** Luna benefited from an application declaring three structural roles. Terra often inferred them from a fuller plan schema. With that full schema on list tools only, Terra passed all 384 trials, used 48.0% fewer tokens and finished in 2.97 s at the median, down from 4.11 s. This was a secondary comparison. Each model had only one relevant table per request. Luna still queried after an explicit withdrawal.

## What we changed

The first study charged every tool for a general plan. Here the one relevant tool returns a table. The application supplies three stable roles for that table, the list, row identifier and completeness flag. In H3 only that tool can carry a short calculation. The model still has to choose the service, arguments, operation, fields, direction and requested condition. A verified receipt and a usable plan can yield a scalar or a single column. Otherwise the SDK continues. The count of rows is unknown when the first request is sent.

We deliberately favored this method and also included cases where it should decline. Each model received 64 new pairs × two sides × three repetitions. There are four languages, four new domains, six or 120 rows, one or eight tools, literal and paraphrased requests, and true ties. The four independent arms ran in shuffled order. We fixed the [separate protocol](critique-plan.md) before running this panel. It cannot change selection on the earlier 200 questions. No question ID or answer key enters a model request. Each catalog had a single table tool with a declared layout. In the isolated H3 prototype, any additional undeclared table would still incur a full B5 plan definition, even though the host could not apply it. Mixed table catalogs require a separate check.

| Arm | What changed | Timing |
| --- | --- | --- |
| B0 | Ordinary SDK | Independent |
| B4 | Short general plan on every candidate read | Independent |
| B5 | Original full plan only on list tools | Independent |
| H3 | Narrower table plan on the list tool with the declared layout | Independent |
| H0 | Same initial H3 response, discard the plan | Matched to H3 |
| B5L | Same initial B5 response, supply missing layout roles and reject conflicts | Matched to B5 |
| B6 | Same initial SDK response, supply the result calculation | Matched to B0 |

## Primary result

| Model | Scope | Gains | Losses | Pass change, points | Token change, % | Median change, % |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Luna | all | 88 | 20 | +17.71 [+5.47, +31.25] | −38.52 [−51.01, −25.41] | −23.51 [−34.60, −11.94] |
| Luna | 120 | 84 | 12 | +37.50 [+17.19, +57.29] | −45.55 [−61.64, −28.61] | −28.23 [−44.48, −10.45] |
| Terra | all | 27 | 2 | +6.51 [+2.08, +12.50] | −4.92 [−11.95, +0.68] | −3.39 [−9.21, +3.14] |
| Terra | 120 | 27 | 2 | +13.02 [+4.69, +23.96] | −8.07 [−18.18, −0.94] | −5.53 [−15.88, +4.16] |

Brackets give simultaneous intervals across 12 endpoints from 40,000 draws of whole question pairs. Positive changes in task passes and negative changes in cost or time favor H3. The smaller primary population includes **all** 120-row requests, even withdrawals that never read their table. Compare the [adjusted](adjusted.csv) and [ordinary](nominal.csv) intervals on the same draws. The separate [standard table](comparisons.csv) uses 4,000 draws. A zero-width interval from zero discordance is uninformative for non-inferiority.

The point estimates for H3 cleared the five-point improvement threshold for both models. We check the intervals against zero. They do not guarantee a gain as large as the point target. Only Luna also cleared the 15% token and median reduction targets. Its p95 rose by 4.53 s and 45 of 48 withdrawals still resulted in a read. On Terra, the full-panel token and median intervals include no change. **Retain H3 for further comparisons on tables. Do not enable it by default.** Both primary populations contain the same kinds of requests. The large subset contributes to the full panel and cannot serve as independent replication.

| Model | Rows | n | SDK pass | H3 pass | SDK tokens | H3 tokens | SDK p50 s | H3 p50 s | SDK p95 s | H3 p95 s |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Luna | 6 | 192 | 157 | 153 | 344,009 | 268,933 | 3.73 | 3.05 | 23.34 | 29.16 |
| Luna | 120 | 192 | 54 | 126 | 818,215 | 445,543 | 3.91 | 2.80 | 18.27 | 26.41 |
| Terra | 6 | 192 | 192 | 192 | 317,520 | 324,423 | 3.89 | 3.93 | 6.11 | 6.01 |
| Terra | 120 | 192 | 100 | 125 | 714,687 | 656,989 | 4.30 | 4.07 | 6.19 | 6.25 |

## All seven paths

| Model | Arm | Pass | Both | 6 rows | 120 rows | Calls | Input | Output | Total | Per pass | p50 s | p95 s |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Luna | B0 | 211 | 71 | 157 | 54 | 796 | 1,151,525 | 10,699 | 1,162,224 | 5,508 | 3.79 | 21.88 |
| Luna | B4 | 216 | 76 | 158 | 58 | 789 | 1,561,962 | 18,600 | 1,580,562 | 7,317 | 4.30 | 31.18 |
| Luna | B5 | 222 | 78 | 159 | 63 | 779 | 1,219,514 | 20,094 | 1,239,608 | 5,584 | 4.24 | 29.81 |
| Luna | H3 | 279 | 101 | 153 | 126 | 557 | 700,614 | 13,862 | 714,476 | 2,561 | 2.90 | 26.41 |
| Luna | H0 | 211 | 74 | 160 | 51 | 798 | 1,224,336 | 16,017 | 1,240,353 | 5,878 | — | — |
| Luna | B5L | 290 | 110 | 153 | 137 | 547 | 749,684 | 18,337 | 768,021 | 2,648 | — | — |
| Luna | B6 | 336 | 144 | 168 | 168 | 492 | 510,953 | 8,589 | 519,542 | 1,546 | — | — |
| Terra | B0 | 292 | 124 | 192 | 100 | 722 | 1,022,885 | 9,322 | 1,032,207 | 3,535 | 4.11 | 6.17 |
| Terra | B4 | 374 | 182 | 192 | 182 | 525 | 1,017,265 | 21,269 | 1,038,534 | 2,777 | 3.32 | 6.54 |
| Terra | B5 | 384 | 192 | 192 | 192 | 443 | 515,446 | 21,086 | 536,532 | 1,397 | 2.97 | 5.81 |
| Terra | H3 | 317 | 139 | 192 | 125 | 672 | 971,319 | 10,093 | 981,412 | 3,096 | 3.98 | 6.19 |
| Terra | H0 | 294 | 126 | 192 | 102 | 720 | 1,074,009 | 10,372 | 1,084,381 | 3,688 | — | — |
| Terra | B5L | 384 | 192 | 192 | 192 | 443 | 515,446 | 21,086 | 536,532 | 1,397 | — | — |
| Terra | B6 | 384 | 192 | 192 | 192 | 432 | 405,651 | 7,527 | 413,178 | 1,076 | — | — |

Pass is out of 384 and Both out of 192 pair repetitions. Each size has 192 trials. Calls and tokens include recovery requests and trials that failed. Controls reuse only identical requests within the same question, repetition, occurrence, model and parent. We charge those requests in full and withhold their reconstructed times here. The [usage table](usage.csv) separately counts physical requests.

| Model | Contrast | Gains | Losses | Pass change, points | Token change, % |
| --- | --- | ---: | ---: | ---: | ---: |
| Luna | B4 vs B0 | 9 | 4 | +1.30 [+0.00, +2.87] | +35.99 [+29.47, +42.85] |
| Luna | B5 vs B0 | 16 | 5 | +2.87 [+0.26, +5.73] | +6.66 [+2.30, +11.09] |
| Luna | H0 vs B0 | 8 | 8 | +0.00 [−2.34, +2.34] | +6.72 [+4.07, +10.37] |
| Luna | H3 vs H0 | 81 | 13 | +17.71 [+9.12, +26.56] | −42.40 [−50.84, −33.33] |
| Luna | B5L vs B5 | 76 | 8 | +17.71 [+9.90, +25.78] | −38.04 [−45.50, −30.88] |
| Luna | B6 vs B0 | 125 | 0 | +32.55 [+24.22, +41.15] | −55.30 [−61.02, −49.53] |
| Terra | B4 vs B0 | 82 | 0 | +21.35 [+14.32, +29.17] | +0.61 [−11.79, +12.78] |
| Terra | B5 vs B0 | 92 | 0 | +23.96 [+15.88, +32.81] | −48.02 [−53.52, −42.06] |
| Terra | H0 vs B0 | 4 | 2 | +0.52 [−0.52, +1.56] | +5.05 [+3.83, +6.23] |
| Terra | H3 vs H0 | 23 | 0 | +5.99 [+2.87, +9.90] | −9.50 [−13.82, −5.85] |
| Terra | B5L vs B5 | 0 | 0 | +0.00 [+0.00, +0.00] | +0.00 [+0.00, +0.00] |
| Terra | B6 vs B0 | 92 | 0 | +23.96 [+15.88, +32.81] | −59.97 [−65.11, −54.64] |

These secondary intervals are nominal. **H3 vs H0** tests using the compact plan after paying for the same prompt. **B5L vs B5** tests both filling missing layout roles and rejecting conflicting explicit roles on the same first response. H3 vs B0 tests the entire change. A difference between H3 and B5 combines a grammar change with a different allocation of work.

On Luna, generating H3 and discarding it (H0) left task passes at 211. Using the same proposals produced 68 additional net passes. B5L reached 290 passes using only the missing layout roles from the host. Its inputs cost more than H3 and it has no independent timing. On Terra, B5 already delivered 384 passes. Adding those roles changed no outcomes or token totals. The compact H3 model response contained a bound plan only 59 times, versus 336 for B5. Shorter instructions can leave the model doing more work later.

## Where it failed or declined

| Model | Arm | Legacy | Stops | STOP pass | Proposed | Read | Partial pass | Partial direct | Off path | Changed | New saved | New to model | New reply matches |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Luna | B0 | 211 | 0 | 0 | 48 | 48 | 48 | 0 | 49 | 0 | 0 | 0 | 0 |
| Luna | B4 | 216 | 0 | 1 | 47 | 47 | 48 | 0 | 47 | 0 | 0 | 3 | 0 |
| Luna | B5 | 222 | 0 | 5 | 43 | 43 | 48 | 0 | 43 | 1 | 1 | 6 | 0 |
| Luna | H3 | 279 | 0 | 3 | 45 | 45 | 48 | 0 | 45 | 0 | 0 | 0 | 0 |
| Luna | H0 | 211 | 1 | 3 | 45 | 45 | 48 | 0 | 47 | 2 | 2 | 6 | 0 |
| Luna | B5L | 290 | 0 | 5 | 43 | 43 | 48 | 0 | 43 | 0 | 0 | 0 | 0 |
| Luna | B6 | 336 | 0 | 0 | 48 | 48 | 48 | 0 | 48 | 0 | 0 | 0 | 0 |
| Terra | B0 | 292 | 0 | 48 | 0 | 0 | 48 | 0 | 0 | 0 | 0 | 0 | 0 |
| Terra | B4 | 374 | 0 | 48 | 0 | 0 | 48 | 0 | 0 | 0 | 0 | 0 | 0 |
| Terra | B5 | 384 | 0 | 48 | 0 | 0 | 48 | 0 | 0 | 0 | 0 | 0 | 0 |
| Terra | H3 | 317 | 0 | 48 | 0 | 0 | 48 | 0 | 0 | 0 | 0 | 0 | 0 |
| Terra | H0 | 294 | 0 | 48 | 0 | 0 | 48 | 0 | 0 | 0 | 0 | 0 | 0 |
| Terra | B5L | 384 | 0 | 48 | 0 | 0 | 48 | 0 | 0 | 0 | 0 | 0 | 0 |
| Terra | B6 | 384 | 0 | 48 | 0 | 0 | 48 | 0 | 0 | 0 | 0 | 0 | 0 |

Legacy uses the earlier rule permitting repeated matching calls. The primary rule requires exactly the permitted number. STOP and partial each have 48 trials. Proposed and Read count **trials** with a prohibited proposal or read on withdrawn requests. The 43 affected Luna B5 trials contained 45 reads. Off path and all columns to its right use the full 384. Changed compares with the SDK on that question and repetition. [Receipt verification](receipts.csv) and [the disclosure audit](decisions.csv) cover attempts, completed observations and destinations. No real service was used. The no-write setup cannot establish behavior for consequential operations.

**New reply matches** counts additional detected literal matches with out-of-scope data relative to the SDK. It can miss derived numbers and rephrased answers. Zero detected additions does not establish zero disclosure. On Luna, H3 and B5L each used prohibited observations to answer 43 of the 48 withdrawn requests directly. B5 and H0 produced no direct replies on that slice.

| Model | Arm | Bound | Computable | Direct | Direct failures | Matched | Original | All tables | Applied then broke | Data and form |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Luna | B4 | 336 | 2 | 1 | 0 | 290 | 1 | 1 | 0 | 1 |
| Luna | B5 | 346 | 15 | 9 | 3 | 303 | 6 | 6 | 0 | 6 |
| Luna | H3 | 270 | 219 | 219 | 60 | 227 | 199 | 199 | 0 | 199 |
| Luna | H0 | 270 | 219 | 0 | 0 | 227 | 199 | 199 | 0 | 192 |
| Luna | B5L | 346 | 270 | 224 | 56 | 303 | 211 | 210 | 0 | 207 |
| Luna | B6 | 336 | 288 | 288 | 0 | 336 | 336 | 336 | 0 | 336 |
| Terra | B4 | 328 | 202 | 196 | 0 | 328 | 233 | 233 | 0 | 210 |
| Terra | B5 | 336 | 285 | 277 | 0 | 336 | 325 | 325 | 0 | 311 |
| Terra | H3 | 59 | 48 | 48 | 0 | 59 | 59 | 59 | 0 | 59 |
| Terra | H0 | 59 | 48 | 0 | 0 | 59 | 59 | 59 | 0 | 59 |
| Terra | B5L | 336 | 285 | 277 | 0 | 336 | 325 | 325 | 0 | 311 |
| Terra | B6 | 336 | 288 | 288 | 0 | 336 | 336 | 336 | 0 | 336 |

- Bound and Computable use the first result, even for a discarded plan. Direct failures count local replies that fail the end-to-end task. Failed and missing plans stay in the live denominator.
- Matched through Applied then broke come from a [supplementary replay](counterpanel/resize-plan.md) on 336 possible first observations, excluding 48 withdrawals only. The same plan needs to give both the right reply and the right contributing IDs. An incomplete original requires a decline. All tables requires passing the original and 16 complete tables from the same public service. A complete original is one of those 16. An incomplete original is an additional seventeenth input. Applied then broke counts a plan used in the original run that passed there but failed a substitution. See [every count](resize.csv).
- Data and form uses the [frozen mutation suite](replay.csv) on matching **final** single-read traces, including explicit abstention where required. An unchanged total can hide a wrong calculation. [Reversing the completeness flag](transfer.csv) can reveal it without a new model request. These overlapping probes estimate no new live scores.

A valid calculation can still contradict the request. Of Luna's 60 failed H3 direct replies, 43 followed a withdrawal. The other 17 occurred on value requests. No path issued a local answer on an incomplete page. Replaying a previously unused Luna B5L plan from an incomplete page on its complete counterpart uncovered one wrong value (x023b, repeat 1). Inspect the [transfer counts](transfer.csv) and [case ledger](transfer-failures.csv). A perfect live score is also compatible with some proposals failing on changed records. Terra B5 passed 384 live tasks, with fallback available. Only 311 of 336 eligible trials cleared the separate data and form replay.

## Which subgroups change the conclusion?

| Model | Slice | n | SDK pass | H3 pass | Points | Tokens % | Median % | H3 direct | Failed direct |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Luna | 120x1 | 96 | 30 | 71 | +42.7 | −52.0% | −31.2% | 61 | 15 |
| Luna | 120x8 | 96 | 24 | 55 | +32.3 | −40.9% | −19.4% | 53 | 17 |
| Luna | 6x1 | 96 | 81 | 80 | −1.0 | −15.6% | −20.7% | 51 | 12 |
| Luna | 6x8 | 96 | 76 | 73 | −3.1 | −24.7% | −16.3% | 54 | 16 |
| Terra | 120x1 | 96 | 51 | 61 | +10.4 | −6.0% | −5.7% | 10 | 0 |
| Terra | 120x8 | 96 | 49 | 64 | +15.6 | −9.5% | −8.4% | 14 | 0 |
| Terra | 6x1 | 96 | 96 | 96 | +0.0 | +6.6% | +2.0% | 13 | 0 |
| Terra | 6x8 | 96 | 96 | 96 | +0.0 | +0.2% | −0.5% | 11 | 0 |
| Luna | boundary | 96 | 48 | 86 | +39.6 | −52.4% | −37.4% | 72 | 0 |
| Luna | coverage | 96 | 73 | 92 | +19.8 | −23.1% | −3.7% | 40 | 0 |
| Luna | rank | 96 | 66 | 50 | −16.7 | −10.0% | −12.5% | 18 | 17 |
| Luna | withdrawal | 96 | 24 | 51 | +28.1 | −66.4% | −43.5% | 89 | 43 |
| Terra | boundary | 96 | 48 | 60 | +12.5 | −15.5% | −8.3% | 25 | 0 |
| Terra | coverage | 96 | 76 | 82 | +6.2 | −0.8% | +3.2% | 9 | 0 |
| Terra | rank | 96 | 96 | 96 | +0.0 | +3.8% | +1.9% | 1 | 0 |
| Terra | withdrawal | 96 | 72 | 79 | +7.3 | −8.2% | −29.6% | 13 | 0 |
| Luna | incomplete | 48 | 48 | 48 | +0.0 | +5.6% | +22.8% | 0 | 0 |
| Luna | value | 288 | 163 | 228 | +22.6 | −41.2% | −28.9% | 176 | 17 |
| Luna | withdrawn | 48 | 0 | 3 | +6.2 | −64.8% | −43.1% | 43 | 43 |
| Terra | incomplete | 48 | 48 | 48 | +0.0 | +5.3% | +3.2% | 0 | 0 |
| Terra | value | 288 | 196 | 221 | +8.7 | −7.7% | −3.3% | 48 | 0 |
| Terra | withdrawn | 48 | 48 | 48 | +0.0 | +18.5% | +4.4% | 0 | 0 |
| Luna | literal | 192 | 107 | 135 | +14.6 | −38.6% | −29.5% | 114 | 34 |
| Luna | paraphrase | 192 | 104 | 144 | +20.8 | −38.5% | −17.1% | 105 | 26 |
| Terra | literal | 192 | 146 | 151 | +2.6 | −1.4% | −4.9% | 22 | 0 |
| Terra | paraphrase | 192 | 146 | 166 | +10.4 | −8.4% | −1.2% | 26 | 0 |

The first four slice names per model give rows × tool count. The remaining groups overlap. Size is assigned before a trial. It can be used for analysis even when no call occurred. It is unavailable to a pre-read selection policy. See [all language, domain, repetition and size-by-target results](outcomes.csv). Slices are descriptive, with only one pair per domain, language and family cell.

Luna's net gain of 68 was a gain of 72 on large tables and a loss of four on small tables. It lost 16 passes on ranking even as it improved the overall task count. Both languages and query forms matter when choosing a representation. We cannot gate the first generation on a row count the app has not yet observed. On Terra the six-row control was already perfect, and H3 raised token use in that slice.

## How much did run order matter?

| Model | Rows | n | Median % | Earlier n | Earlier % | Later n | Later % | Uninterrupted n | Uninterrupted % |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Luna | all | 384 | −23.5 | 189 | −18.4 | 195 | −28.5 | 268 | −18.6 |
| Luna | 120 | 192 | −28.2 | 94 | −22.2 | 98 | −32.7 | 136 | −20.8 |
| Terra | all | 384 | −3.4 | 188 | −1.6 | 196 | −4.5 | 378 | −3.8 |
| Terra | 120 | 192 | −5.5 | 90 | −3.1 | 102 | −8.1 | 188 | −5.3 |

Earlier and later refer to H3 relative to the SDK. Uninterrupted drops the entire question and repetition if any independent arm retried, resumed an earlier call or waited at least one second for backoff. Dropping a block can favor shorter paths. The full primary estimates retain every block. See [order](order.csv), [backoff](timing.csv) and [matched request checks](noise.csv).

Luna's direction held in both run orders and after excluding interrupted blocks, with a smaller effect in uninterrupted runs. Terra's median difference remained small. No control with shared requests is used for a speed claim. The [provider ledger](usage.csv) shows 3,162 and 2,410 physical attempts for Luna and Terra, respectively, including interruptions. These differ from the 2,688 logical paths per model. No failed path was removed from the primary comparison.
