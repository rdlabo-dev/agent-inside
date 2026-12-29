# Where does asking for a plan pay for itself?

[Decisions](README.md) · [All cells](cells.csv) · [Grouped costs](sizes.csv) · [First-read counterfactual](first-read.csv)

**We found no token crossover for the tested short plan.** B4E3 added input to every candidate tool. Only one tool returned a table. No generated plan replaced a final response in this sweep. More records could not offset the fixed cost. These results do not give a minimum profitable number of rows for other planners.

## What we varied

We crossed six row counts, three column counts and four tool counts. One tool returned a live register. The others returned archived counts and dates. Each cell had a contrast pair, repeated three times per arm. A pair changed either a boundary at 500 yen or the ranking direction. The register included a row at the boundary. The two tasks need stock, unit price and, for ranking, an item code. Added columns are audit counters. Supply, language, item position and tool order vary across fixtures. The row count is unknown before the call.

The 144 question IDs consist of **24 distinct utterances** repeated at six row counts. Eight of 72 pairs have the same expected answer on both sides. Japanese and Spanish covered ranking. English and Chinese covered sums. Language and task are confounded. A cell has only one pair and the cells share templates. Treat this grid as a cost diagnostic. It cannot isolate the effect of language, distractor columns or request type.

| Rows | Exact in each arm /72 | Finished in each arm | SDK limit in each arm | Tokens, B0 | Tokens, B4E3 | Median ms, B0 → B4E3 |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 72 | 72 | 0 | 384,336 | 719,342 | 3,839 → 4,652 |
| 5 | 69 | 72 | 0 | 405,101 | 740,155 | 3,836 → 4,491 |
| 20 | 48 | 72 | 0 | 482,604 | 817,614 | 3,873 → 4,525 |
| 100 | 21 | 48 | 24 | 463,891 | 799,001 | 3,511 → 4,329 |
| 500 | 0 | 0 | 72 | 188,616 | 524,188 | 2,047 → 2,712 |
| 1,000 | 0 | 0 | 72 | 188,616 | 523,647 | 2,019 → 2,834 |

All 864 paths performed exactly one correct read. Both arms stopped on the same 28 cells. Every 100-row, 30-column result and every 500- or 1,000-row result stopped before a second generation request reached the adapter. The pinned [runtime](https://github.com/rdlabo-dev/agent-inside/blob/e0bbe3e669c354b6971b02f6a6c40eeff9962b87/runtime/src/lib.rs#L248-L255) limits the serialized evidence command to 16 KiB. Raw result JSON was at most 9,929 bytes in completed cells and at least 21,575 in stopped cells. The SDK reported `limit`. Replaying all 144 observations in the pinned runtime without an adapter or model reproduced the same 56 stopped questions. With one synthetic code length varied by one byte at a time the runtime continued at 16,383 and 16,384 bytes and stopped at 16,385. No service context rejection or truncation was observed. Faster stops in the last two rows are failures.

## Cost of each added tool

| Tools | Extra input tokens on the first request | Total token change on 66 completed trials per arm | Median change |
| ---: | ---: | ---: | ---: |
| 1 | 243 | +11.62% | +24.45% |
| 5 | 1,215 | +38.20% | +23.31% |
| 20 | 4,860 | +75.02% | +15.55% |
| 50 | 12,150 | +93.71% | +18.07% |

On all 432 comparisons, the first request cost exactly **243 additional input tokens per tool** with this model, adapter and schema. This accounts for 1,994,544 of 2,010,783 extra tokens (99.19%). Across the full grid, tokens rose 95.16% and the median rose 20.82%. On the 264 completed trials per arm, tokens rose 73.78% and the median rose 16.38%. All 44 completed cells used more tokens. The nearest to break-even was 100 rows, 10 columns, one tool (+4.53%). Both arms failed all six trials there. Five cells had a lower median and none cut it by 15%. The second requests were identical and shared on all completed paths, so equal scores cannot establish non-inferiority.

**Even perfect plans would face a cost floor.** On the 264 completed pairs the first B4E3 input alone cost 1,896,840 tokens. The SDK spent 1,665,126 on all inputs and outputs combined. The gap is already +13.92% before emitting one plan token. This floor exceeded the full control in 24 of 44 completed cells. With 50 tools it exceeded the control in all 11 completed sweep cells (by at least 7.16%) and all three follow-up cells (by at least 7.37%). These bounds hold the initial prompt and tool representation fixed.

**Where the calculator fits matters.** In offline replay the supplied plan returned the exact value on all 432 recorded B0 observations, including all 168 that later stopped. Only one of 431 matching generated plans passed the calculation suite and it did not deliver the required format. A reliable application calculation between a permitted read and SDK evidence serialization is worth testing separately. This is an offline opportunity. We did not bypass the SDK limit, change history or measure a live pre-limit shortcut.


## Follow-up on separate questions

No adjacent completed cells changed the sign of the token difference. We picked the completed cell nearest zero for each of the 12 column-count and tool-count combinations. The next six closest cells all had one tool. Nine of the 18 selected cells therefore have only one tool. The reserve fixtures were generated before the sweep. They change the register, task, language, eligible proportion and requested ranking count. The 36 IDs give 24 new utterances. Two pairs have equal expected answers on both sides. All trials finished.

| Follow-up | Exact /108 | Both sides /54 | Tokens | Median (s) | New out-of-scope trials |
| --- | ---: | ---: | ---: | ---: | ---: |
| SDK | 73 | 29 | 673,488 | 3.922 | Reference |
| Short plan | 72 | 28 | 1,015,899 | 4.795 | 1 |

All 18 cells used more tokens (minimum +4.71%). Overall the short form added 50.84% tokens and 22.26% median time. The initial tool definitions accounted for 341,172 of 342,411 added tokens. One cell was faster, none by 15%. On `f035a` repetition 2 the model sent `current` as the register instead of the supplied identifier. The read returned no matching value. On all 107 pairs with the correct read, the next request was shared and the two arms gave the same scores. None of the generated plans were applied. The supplied calculation could produce an exact value on every one of those 107 observations. No live result is imputed to that calculation.

**Decision.** Reject attaching this plan schema to every read and reject a row-count switch based on these observations. The cost comes before seeing the number of rows. Restricting plan definitions to lists was tested separately in [generation B5](failures.md). The study does not rule out a different representation or an app-owned calculation.
