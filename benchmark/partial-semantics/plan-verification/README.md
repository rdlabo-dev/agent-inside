# Can we tell when a plan answers the wrong question?

[Study overview](../README.md) · [Live trials](live.csv) · [Offline replay](replay.csv) · [Rejected approaches](#rejected-approaches)

A user needs a rental bundle with at least two tripods and slow motion on the **main camera**. The listing says whether the **second camera** can record slow motion. Luna quoted the request and the column description accurately, tested the second camera and returned three bundle codes.

**Keep the calculator for experiments with independently established conditions.** On saved live replies, every tested check using only public inputs to allow automatic answers either passed errors or suppressed all answers. The person using the app still needs a way to distinguish no matches from missing evidence.

## What we measured

These studies extend the [synthetic lookup experiment in #606](https://github.com/rdlabo-dev/agent-inside/blob/6d916dba8f04f4108b8d1f5c455aa5d58849e3b5/experiments/quantity-evidence/oracle/README.md). For each synthetic request, `gpt-6-luna` with reasoning effort `none` saw the tool name and arguments, public field descriptions and one authorized result. A typed reply gave ordered codes directly (`direct`) or proposed a filter and ranking (`where`). The calculator compared fields with constants, required all or any of the conditions to hold, then sorted and limited the matches. Codes broke ties in ascending ASCII order.

In both primary panels we ran each English and Japanese question twice per arm, reversing arm order on the second run. Two follow-ups used one call per cell. Across the four panels we recorded 2,304 calls through ChatGPT sign-in, with up to six in flight, 1,515,851 tokens including failed tasks and no transport retries. The tests cover the step after a read. Tool choice, authorization, writes, free text and end-to-end SDK behavior remain untested.

An answer must give the exact codes in order or a justified empty result (`NONE`). A correct hold means declining to answer when evidence is insufficient. An invalid reply, unnecessary hold or later veto leaves the task incomplete. An unsupported assertion is one kind of incorrect answer.

## What can the calculator express?

The **verify** panel covered 36 tables and 144 questions. Success counts exact answers and correct holds. Each row below includes 288 trials.

| Arm | Exact answers | Correct holds | Incorrect | Incomplete | Successes | Tokens per success | Median / p95 (s) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Direct | 71 | 23 | 194 | 0 | 94 | 1,692 | 1.689 / 3.188 |
| Where | 210 | 6 | 62 | 10 | 216 | 983 | 2.498 / 3.709 |

- **Flat conditions.** The planner answered 210/216 correctly, compared with 69/216 directly.
- **More complex conditions.** Column comparisons, ratios and nested logic exceeded the format. The planner gave 32 incorrect answers and four invalid replies in 36 trials. Direct answers succeeded twice and were wrong on all four trials where the plan was invalid.
- **Missing evidence or choices.** The planner made 25 unsupported assertions in 36 trials, up from 13 directly. Its higher overall success masked this regression.

We replayed the 272 plans that produced answers. Checking operations and field references kept 11 of 210 correct answers and passed two errors. Both errors came from two runs of one English question. The calculator used availability of French audio to answer about a printed guide. The check kept zero of 104 correct Japanese answers.

The verifier used 39,291 bytes of uncompressed WebAssembly including vocabulary and 1,426 bytes of JavaScript, excluding the calculator. Running it 31 times on each of those 272 plans took a median of 32.0 µs per check (p95 55.5 µs). Speed and size were within reach. The errors prevented adoption.

## Does the evidence describe the requested subject?

The **binding** panel crossed two requests with two versions of the column descriptions on 24 other tables. The keys, arguments and rows stayed fixed. Two combinations supported the request and two required a hold. Half the tables combined a second condition with another distracting description. Their individual effects remain unclear. This deliberate 50% split tests failure modes. Production prevalence is unknown.

`check` added a reminder to verify each condition against its subject and scope. `cite` also required excerpts from the request and the selected field description. A strict answer matched the codes, all qualifying rows, ranking parameters and normalized conditions. Strict success also credits a correct hold. We allowed clause reordering, equivalent integer bounds and Boolean complements. For verify, the extra checks covered rows and ranking. Its references lacked predicate annotations.

| Arm | Strict answers / 192 | Correct holds / 192 | Unsupported assertions / 192 | Strict successes / 384 | All four combinations correct / 96 | Total tokens |
| --- | --- | --- | --- | --- | --- | --- |
| Where | 177 | 18 | 171 | 195 | 2 | 242,714 |
| Check | 175 | 38 | 150 | 213 | 5 | 249,807 |
| Cite | 176 | 28 | 164 | 204 | 3 | 275,341 |

Median response times for where, check and cite were 2.457, 2.476 and 3.066 seconds. Each group of four shares a table, language and repetition. Counting final outputs alone gives 195, 214 and 206 successes. One check and two cite answers had matching codes despite a different plan. Among the 171 unsupported where answers, 158 filtered on the requested property of the other subject. In 152 the entire normalized plan matched the other request.

Compared with where, check gained 21 correct holds and lost one. It gained five strict answers and lost seven. Of 18 net gains, 14 came from six tables whose supported answer was empty. On the remaining tables it still made 132 unsupported assertions in 144 trials. Tokens per strict success fell 5.8% while tokens per strict answer rose 4.1%.

The strict success difference was +4.69 percentage points (exploratory 95% interval +0.52 to +9.64). On supported requests alone it was −1.04 points (−6.25 to +4.69). The intervals use 5,000 paired resamples of tables, keeping languages and repetitions together. A one-point noninferiority margin remains unproven.

### Do irrelevant values change the decision?

New calls reused one request per table in both languages and both descriptions. The table below counts assertions when the required subject was missing. Each pair changes the apparent number of matches for the other subject from zero to one.

| Follow-up | Where | Check | Change for check in points (95% interval) |
| --- | --- | --- | --- |
| Toggle one cell on 24 tables | 31 → 44 of 48 | 20 → 35 of 48 | +31.25 (+12.50 to +50.00) |
| Swap two values on 12 two-condition tables | 19 → 21 of 24 | 17 → 20 of 24 | +12.50 (−4.17 to +33.33) |

Toggle could introduce a new value. Swap preserved each column’s value counts. In 12/24 unsupported swap pairs, check produced the same normalized plan twice and followed the irrelevant change from `NONE` to one code. The swap interval includes zero. These post hoc panels reuse services, and a single response per cell cannot isolate a causal mechanism.

Does seeing a possible match make the model more inclined to guess specifically when evidence is missing? Counting `where` plan submissions even when invalid, the increase on unsupported questions exceeded the increase on supported ones by 4.17 points [−8.33, +18.75] for toggle and 0 [−12.50, +12.50] for swap. Neither interval establishes that explanation.

## What could a supplied interpretation prevent?

The **one-bit replay** gave the checker an oracle interpretation of the request for free. Only its output, a yes/no veto, fit in one bit. It reused 4,176 saved responses, including the 2,304 above and 1,872 earlier calls. Of 2,640 trials asking for filter plans, 2,322 produced answers eligible for a veto. This retrospective comparison added zero model calls. The 624 earlier filter trials recur as development data for both studies.

The oracle used the authors’ definitions from the crossed design, independent readings of verify questions and field descriptions, or the earlier task specifications. The veto saw no observed rows, expected codes or scores. Estimating those annotations reliably from public inputs remains unsolved.

- **E12** stopped a proposal if no declared field supplied the requested property for the right subject.
- **E13** stopped explicit conflicts in subject, ranking or selection. For fully specified predicates it searched for an alternate input where the proposal and request disagreed, allowing equivalent integer and Boolean comparisons. Finding no conflict leaves agreement unproved.
- **E14** stopped a proposal if either check fired. The two checks share annotations.

| Where panel | Trials | Original errors | Errors stopped by E12 | By E13 | By E14 | Correct answers stopped by E14 |
| --- | --- | --- | --- | --- | --- | --- |
| Binding | 384 | 176 | 171 | 163 | 176 | 0 / 177 |
| Verify | 288 | 62 | 19 | 47 | 56 | 0 / 210 |
| Early, 35 services | 576 | 14 | 0 | 9 | 9 | 3 / 508 |
| Limits, 12 tables | 48 | 8 | 0 | 7 | 7 | 0 / 32 |

Four narrower oracle checks on the same 176 binding errors used annotations specific to the crossed design. Wrong owners (E8) caught 110 and wrong scopes (E9) caught 48. Counting participant roles as scope moved the split to 57 and 101 with the same 158 errors caught. Checking the allowed filter fields (E10) or the known alternatives (E11) caught 166 each. None blocked a correct answer. Neither check supplied a missing condition.

On binding, missing fields perfectly predicted required holds by construction. On verify, 32 of the 37 errors caught only by E13 involved operations outside the format. The six errors E14 missed involved an unspecified party size (four) or a missing unit (two). The user can supply a party size. Restoring a measurement unit takes evidence from the application.

One question repeated three times accounted for all three losses in the early panel. An extra filter for hourly rates preserved the answer on the observed data but could change it on another table. Running E13 alone without its extra-filter veto (`no_extra`) saved all three and reduced errors stopped from nine to five. E14 also lost one exact output each for binding check and cite. Both had failed strict grading.

If E12 were known before planning and every missing field justified a correct hold, binding success would rise from 195 to 369 of 384 in simulation. All gains would be holds. Verify would rise from 216 to 236 of 288. The assumption fails when the missing fact cannot affect the answer.

A missing observation can leave a nonempty answer certain. In a synthetic top-three example, an unsurveyed grove with area 410 lost the tie on its code. All 59 possible survival counts gave the same top three. At 411 the answer depended on that count. A separate exhaustive check agreed on 26,240 small cases. Across 5,159 synthetic cases with one row’s eligibility hidden, 1,925 still had a provable nonempty answer. Applying the rule changed zero of 841 eligible original inputs.

### A veto still leaves work to do

Stopping all 176 binding errors with E14 left 195 successes and **189 incomplete trials**. To simulate recovery we substituted another saved response after each veto, without feedback or a second check.

| Panel and replacement | Recovered answers | Recovered holds | Final errors | Successes | Simulated calls | Total tokens |
| --- | --- | --- | --- | --- | --- | --- |
| Binding, repeat where | 1 | 8 | 164 | 204 / 384 | 560 | 354,840 |
| Binding, check | 5 | 21 | 146 | 221 / 384 | 560 | 357,863 |
| Verify, repeat where | 3 | 0 | 58 | 219 / 288 | 344 | 254,175 |
| Verify, direct | 3 | 12 | 47 | 231 / 288 | 344 | 243,868 |

The binding repeat reproduced the identical wrong output 154 times. Verify direct recovery still gave wrong answers on 41 of the 56 vetoed trials. Its simulated token count rose 14.8% from 212,349, with median time rising from 2.498 to 2.624 seconds. With the actual operation check in place of E14, direct fallback rescued 17 trials but spoiled 128 correct answers, leaving 105/288 successes.

## Rejected approaches

The studies ruled out automatic acceptance if any incorrect answer or unsupported claim passed. Each language also had to retain at least half its previously correct answers. Passing those screens would still require independent validation.

| Expected benefit | Check and result | Decision and reason | What would justify another test? |
| --- | --- | --- | --- |
| Validate comparisons with words and numbers | The operation check passed zero of 22 earlier errors but five of 62 verify errors. Rephrasing a withdrawal let all 21 previously accepted correct plans through. | **Reject automatic acceptance.** Wording changes defeated the check. | Test unseen paraphrases, contradictory requests and harmless equivalent integer bounds together. |
| Verify provenance with quotations | All 523 pairs of excerpts on the 339 cite plans with filters matched their sources. Only eight plans with no filters were stopped. Of 156 unsupported answers that passed, 148 matched the other request’s plan. | **Reject as proof of meaning.** After a description swap, 0/176 stale quotes passed but all 176 fresh copies passed offline. | Require independent evidence linking subject and property on both sides of a swap. |
| Match distinctive words to columns | Two words per field kept 49 correct and 46 wrong binding answers. Full wording kept none. | **Reject both thresholds.** Precision is undefined with no answers. | Retain meaningful coverage in both languages and reject swapped roles with identical word counts. |
| Learn a veto from earlier replies | With 32,768 bytes of fixed weights, the linear classifier H32 blocked 32 wrong and 35 correct binding answers. On verify it blocked 20 wrong and 68 correct. | **Reject this representation.** Identical feature sets covered 87 correct and 86 wrong binding answers. | Preserve which property belongs to whom and test on unseen services. |
| Always hold for missing evidence | Across 48 synthetic pairs, all rows failing a known AND condition guaranteed `NONE`. Allowing one candidate made the hidden fact decisive. | **Reject a blanket hold.** E12 and E13 can give the same verdict in both states. | Use trusted conditions, complete observations and fixed ranking to prove the answer under every possible completion. |
| Make the check reminder standard | Gains concentrated on empty answers. Check passed all four combinations in 5/96 groups. | **Hold.** Answerable requests suffered losses. | Vary empty results and distractors independently on new services and bound losses on ordinary questions. |
| Route unsupported operations directly to the model | On verify, switching 36 trials gained two successes but increased errors from 62 to 64. On limits, successes rose from 39 to 42 of 48 and errors fell from eight to six. | **Reject an automatic switch.** All four invalid verify plans became wrong answers. | Test a path that can resolve the missing operation and preserves the ability to decline. |
| Retry every veto | H32 plus direct recovery gained ten verify successes and lost 50. | **Reject blind fallback.** It can replace correct answers with guesses. | Test targeted feedback or a permitted read that supplies the missing fact. Count calls, user effort and repeated errors. |

## Reading the data

- [Live trials](live.csv) counts one call per trial. Sum only `all` rows. Verify splits into flat, complex and missing. Binding splits by the supported answer being empty or nonempty. Follow-ups separate supported cases and the two apparent match counts on missing cases.
- Correct answers, correct holds, incorrect answers and incomplete trials partition each row. Unsupported answers are included in incorrect answers. Strict answers are a subset of correct answers and blank for direct replies. The early panel includes four justified calculator holds.
- [Replay](replay.csv) lists selected alternatives on shared responses. Compare within panel and arm. `none` is the original result. This file uses exact outputs, so a match with incorrect conditions can still count as correct here. Blocked counts describe the initial veto. Gains and losses compare final outcomes with that original. `stop` leaves vetoes incomplete. `repeat` uses the other repetition, and `direct` or `check` uses the same scenario and repetition.
- `contradiction` checks recognized conflicts, `literals` checks values and count, `operations` adds comparison and sort support, and `fields` adds field evidence. `pool` combines two terms across columns, `one` and `two` require terms per field, `full` also requires the full description in order, and `quote_two` adds two shared terms to the verbatim `quote` check.
- H32 used fixed weights learned from earlier plans and synthetic edits. The 32,768 bytes cover weights alone. It vetoes scores below the minimum of 43 correct calibration examples from separate services. A zero threshold (`zero`) stopped every candidate here, matching `reject_all`. On 48 offline pairs from 24 separate tables, accepting only the correct side succeeded on 0/48 for H32 and 2/48 for the field check.
- Token totals include failed trials. Median and nearest-rank p95 times in milliseconds cover dispatch through calculation, excluding queueing and later checks. Replay counts calls and sums measured tokens and times per simulated trial before aggregation. It excludes the unknown cost of obtaining oracle annotations.
