# Can a model choose the right rows after a lookup?

[Study overview](../README.md) · [Ranking results](rankings.csv) · [Follow-up decisions](feedback.csv) · [Rejected approaches](#rejected-approaches)

Someone asked for the three cheapest options with bookings below **each option’s capacity**. Luna proposed `booked < 8`. The calculator put `0757` first in the Japanese trial. It had four bookings for three places. The English version of the same question produced `booked < 3`. Both plans ran. Neither returned the correct list.

**Evaluating a filter over every row helped on ordinary requests.** Asking Luna to write the filter still left the application with a decision it could not verify from the plan alone. We kept the calculation as a research prototype for conditions established independently of the plan. No SDK behavior, app settings or permissions changed.

## What the calculator could establish

The [offline study for #606](https://github.com/rdlabo-dev/agent-inside/blob/6d916dba8f04f4108b8d1f5c455aa5d58849e3b5/experiments/quantity-evidence/oracle/README.md) supplied eligible positions, the numeric column, sort direction, count and code column. All 22 rankings passed. Substituting another numeric column gave 43 wrong answers in 46 trials. The 22 questions reused an orchard pair and 20 questions from the earlier planning study.

We then asked `gpt-6-luna` to make those choices after one authorized synthetic lookup, outside the SDK loop. The model saw the request and the observation. Each ranking requested a single reply. The calculator broke ties by ascending ASCII code even for descending rankings.

## Ask for the filter or the row numbers?

We tested 48 previously unused questions, 24 each in English and Japanese, three times per method. The tables held 7, 13 or 19 rows. All methods saw the full table and public field descriptions and used a structured reply.

| Model returns | Correct / 144 | Wrong | Unresolved | Total tokens | Tokens per success | Median / p95 (s) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Final codes (`direct`) | 93 | 51 | 0 | 105,268 | 1,131.9 | 1.696 / 2.768 |
| All eligible positions (`rows`) | 98 | 41 | 5 | 120,668 | 1,231.3 | 2.199 / 3.258 |
| Comparisons joined by `all` or `any` (`where`) | 135 | 0 | 9 | 132,502 | 981.5 | 2.597 / 4.088 |

For example, to find two available books of at least 125 pages with the fewest copies in the library, Luna could specify `lendable = true` and `pages ≥ 125`. The calculator would then sort all qualifying books by copy count and take the first two.

The last two methods used the same local sort and limit. With `where`, the calculator also evaluated the comparisons on every row. Compared with `rows`, it gained 42 successes and lost five, a difference of 25.7 percentage points (exploratory 95% interval +11.8 to +40.3). Against `direct` it gained 45 and lost three. The token cost per success fell while both total tokens and median time rose.

Local processing after the `where` response took a median of 41.33 µs on these questions. The new filter added 2,125 bytes of JavaScript source, excluding the existing ranking code and model schema. It could return `undefined` on an invalid field, missing value or incomplete page. `NONE` meant a verified empty set.

In 36 of the 98 correct `rows` results, the eligible set was wrong. Changing only the ranking values exposed all 36 errors. Every correct `where` reply selected the full set. The nine unresolved replies used descriptions in place of field keys, such as `weight in kg` for `mass`.

### Where the advantage ended

In a separate set of 16 questions repeated three times, half required withholding the answer. A deliberate `?` or a hold by the calculator for insufficient evidence could succeed. An invalid plan received no credit.

| Method | Correct when answerable / 24 | Correct holds / 24 | Unsupported answers / 24 | Unresolved on those 24 |
| --- | ---: | ---: | ---: | ---: |
| Direct | 24 | 10 | 14 | 0 |
| Rows | 23 | 15 | 9 | 0 |
| Where | 24 | 10 | 6 | 8 |

The six unsupported `where` answers assumed a period three times, ignored an unknown limit twice and excluded daily rates once when asked to compare all rates per hour. Across the full 576-trial panel, eight more errors involved unit conversion, mixed currencies or reversed ordering.

After seeing the first repetition, we added a separate challenge with 12 new tables and 48 English and Japanese questions, one trial per method. On four tables, simple requests passed 8/8 with `where`. Changing the request to require nested logic, a comparison between columns, subtraction or exclusive OR gave **0/8**, with seven wrong answers and one invalid plan. Direct answers passed 3/8 and row positions 4/8. In one Japanese trial `verified AND (local OR express)` became `verified OR local OR express`.

An offline check varied the tables for the 508 `where` answers that were already correct in the main panel. Reordering rows, swapping values and testing boundaries, missing data and other changes produced no errors across 70,511 variations. This checks execution on selected plans. It cannot detect a misread request in the first place.

## Why test filters in the first place?

With the right filters supplied offline, groups of positions ordered by each complete integer column let the calculator recover 22/22 answers. Result bodies grew 16%. In the first live study (`quantity`), Luna saw the original table (`raw`), the table plus those groups (`orders`), or the table plus an unsorted index of positions (`index`). The `plan` variant asked for all eligible positions and ranking parameters from the original table.

| Panel | Reply | Trials per method | Raw | Orders | Index | Plan |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Original rankings | Text | 66 | 4 | 5 | — | 8 |
| Original rankings | Structured | 22 | 2 | 1 | — | 10 |
| Contrasts | Text | 30 | 18 | 20 | — | 16 |
| Contrasts | Structured | 10 | 7 | 8 | — | 7 |
| New domains | Text | 48 | 33 | 32 | 31 | 30 |
| New domains | Structured | 16 | 12 | 13 | — | 12 |
| Changed conditions | Text | 96 | 73 | 63 | 68 | 68 |
| Changed conditions | Structured | 32 | 20 | 23 | — | 28 |
| Language and direction | Text | 48 | 25 | 22 | 27 | — |
| Language and direction | Structured | 48 | 23 | 19 | — | 22 |

Compare successes within a row. A dash means the method was omitted. The first four text panels used three repetitions. We fixed the new domains and changed conditions before scoring the first panel. The last crossed English and Japanese with both directions on 12 tables once. Structured follow-ups used one repetition and changed the instructions and schema. The submission function had no business effect.

Of 368 trials requesting a position plan, 32 required a hold and another 78 produced no definite answer. Of the remaining 258, 184 returned the right codes. **82 of those 184 had the wrong eligible set.** The other 102 matched the full plan. Replacing only the positions with the reference positions gave 258/258 in this selected offline replay.

For example, the three active kilns with the largest temperature deviations had to score at least two for quality. Luna included `AB166` with a quality score of zero. Its deviation of 0 °C kept it out of the top three. Swapping its deviation with the 7 °C reading for `3EC97` made the saved plan return `AB166` third. The correct third code after the swap was `03558`.

## Does explaining a missing answer help?

A second task asked whether a roll exceeded a length threshold. The right next step depended on an unresolved choice, an omitted measurement or a meter that reported only a lower bound. The model could ask the user, request archive details or hold. Only a correct ask or detail request received a simulated follow-up. Success required the right first step and, when applicable, the right final comparison. No archive was contacted.

In the offline simulator, both full evidence and a correct reason with context completed all 36 paths. In the structured Luna test, full evidence alone completed 22/36. Adding a reason code or prose yielded 26/36 each. Among 27 restricted cases, these variants proposed 1, 1 and 7 forbidden lookups respectively. The seven included six unavailable lookups and one explicit user prohibition.

In the text trial, those variants completed 21, 14 and 29 of 108 paths. With the observation alone, all 36 replies requiring a question contained “which”, yet none returned the required `ask` token. A useful question in free text could fail this contract. Early failures can make a method look cheaper.

## Rejected approaches

| Expected benefit | Check and result | Decision and reason | What would justify another test? |
| --- | --- | --- | --- |
| Help sorting by always adding order groups | On changed conditions, 73 → 63 of 96 with 27.9% more tokens. On the language and direction check, unsorted positions beat sorted groups 27 to 22 of 48. | **Reject by default.** More order information did not consistently improve selection. | Beat both the original table and the unsorted control across directions and languages. |
| Accept any executable position plan | Of 30 plans that returned the right codes on new domains in the text trial, 21 had the wrong eligible set. All 21 failed at least one swap of ranking values. | **Reject automatic acceptance.** A correct top three can conceal an ineligible row. | Establish the full eligible set independently and bind positions to the observed table. |
| Trust agreement across three repetitions | Luna was consistently wrong on three questions involving direction, period and currency. | **Reject agreement as proof.** Even with the period unspecified, all three replies chose the current value. | Establish the requested meaning independently and withhold unsupported operations. |
| Run a filter whenever its syntax is valid | Seven wrong answers and one invalid plan on eight requests outside the format. | **Reject.** The model can replace a comparison between columns with a constant. | Check that the format can express the request and verify column roles independently. |
| Use a reason to authorize another lookup | With a deliberately wrong reason, text responses completed 12/54 with the observation alone, 8/54 with a code and 7/54 with prose. Unnecessary requests rose from zero to two and five. | **Reject.** A reason cannot grant access or establish a need to read. | The host checks availability and permission. Compare against full evidence through completion, including refusals. |

## Counting and scope

All live runs used Luna through ChatGPT sign-in with reasoning effort `none`, up to six concurrent requests and deterministic scoring. No business reads or writes ran. Times span first dispatch through the last response, including retries and follow-ups. The filter study includes local processing. The paired interval resampled the 24 ordinary tables 5,000 times, keeping both questions and all repetitions together. These synthetic panels cannot establish production error rates.

| Study | Initial trials | Follow-ups | Retries | Sends | Input tokens | Output tokens |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Quantity | 2,364 | 98 | 9 | 2,471 | 940,037 | 44,786 |
| Where | 1,872 | 0 | 0 | 1,872 | 1,238,247 | 84,340 |

Of 2,471 quantity sends, 2,461 succeeded. Seven returned HTTP 502 and three returned HTTP 504. One text plan exhausted its retries and stayed in the denominator of 66. Usage on failed sends is unknown. The language and direction text collector expected three repeats instead of the scheduled one and exited with an error. All 144 scheduled replies were present exactly once. The filter study received every response.

The main filter comparison repeated 192 questions three times per method. Of these, 128 reused earlier ranking questions with fresh replies. For those questions the direct and position methods reused 256 distinct request bodies from the structured controls. Each method ran first, second and third once per question. The other 48 ordinary and 16 safety questions were new. The 144 additional challenge replies appear under `where/limits`.

- [Rankings](rankings.csv) compares exact ordered codes, `NONE` for a proven empty answer and `?` for a required hold. Successes include correct holds. Wrong answers include unsupported claims on required holds. Unresolved trials include misplaced holds, invalid replies and exhausted requests. `masked` counts correct code lists with the wrong eligible set or ranking parameters. It is blank without a plan.
- [Feedback](feedback.csv) counts complete paths as successes. `bare`, `code` and `prose` omit the original observation. `full`, `fullCode` and `fullProse` retain it. `restricted` counts trials where detail was unavailable or prohibited. `forbidden` counts requests in those trials and `unnecessary` counts permitted requests that served no purpose.
- In both files `format-` marks the structured quantity follow-ups, `stress` covers changed conditions, new domains or injected wrong reasons, and `cross` varies language and direction. `sends` includes retries and follow-ups. `p50_ms` is the trial median and `p95_ms` the 95th percentile in milliseconds. Keep panels separate when comparing success, time and tokens.
