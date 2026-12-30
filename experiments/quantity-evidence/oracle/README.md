# What work can move past the lookup?

A grower asks for the three heaviest eligible plots. Two plots tie at 455 kg. Reversing the whole list to get descending weights puts the wrong plot first in the tie. The answer must preserve ascending plot codes.

These three offline experiments start with one authorized, synthetic observation. An **oracle** supplies the parts of the request that the harness cannot yet establish. We test what those facts enable and what breaks when one is wrong. No inference, service access, Rust changes or SDK integration. [Counts](results.json) are deterministic checks, with no estimate of model accuracy, latency or billed tokens.

| Proposal | Result with supplied facts | Decision |
| --- | --- | --- |
| Return a short plan after seeing the rows | 22/22 rankings correct. Changing only the numeric column gave 43 wrong answers in 46 substitutions. | Test as a final response format. Reject treating a valid plan as proof of intent. |
| Append order groups without removing rows | 22/22 rankings recoverable. The result bodies grew 16.0%. | Test as a display aid. Reject dropping the original evidence or trimming before filtering. |
| Explain an unresolved comparison | Correct reasons plus context completed 36/36 paths. Full evidence plus context did too. Following the reason alone proposed nine forbidden reads. | Test reasons against the full evidence control. Reject using a reason as authority for an action. |

## Reproduce

From `experiments/quantity-evidence/oracle` with Node.js 24, run the commands below. No installation, network or credentials are needed.

```sh
node --test *.test.mjs
node run.mjs | diff - results.json
```

The tests exercise the frozen cases, 1,296 small ordering combinations, incorrect plans, wrong reasons and the export and scoring functions. These Node scripts isolate decisions around the [quantity calculator](../README.md). They do not parse language or call the Rust functions. In particular, a Rust `None` alone does not identify the reason for abstaining.

## 1. Choose a calculation after seeing the result

The [earlier planning experiment][planning] asked for a plan when proposing the tool call. Here the first read is over. The proposed plan replaces the final generation's **output format**. The [executor](rank.mjs) has only the result and the plan. It cannot make another call. For the orchard example, use all four matching positions in the original one-based order.

```json
{"rows":[4,7,8,10],"orderBy":"harvest_kg","direction":"desc","tieBreak":"plot_tag","limit":3,"select":"plot_tag"}
```

The executor returns `V9G,E6F,P6B`. Ascending gives `P6B,Z2M,E6F`. The oracle supplies the eligible positions, numeric field, direction, count and code field. The harness still needs a trusted observation, list shape and completeness signal. This protocol only covers fixed ID lists with an ascending ASCII code tie break. It makes no claim about prose, other fields or earlier tool choice.

[The original panel](ranks.jsonl) contains the [orchard pair][orchard] and all 20 fixed-answer ranking questions from the [separate planning confirmation generator][build] in four languages. We kept the questions, row order, columns, public descriptions, arguments and [independent answer keys][key]. We normalized the list and completeness fields to `rows` and `complete`. Each line stores the shared result once. The two questions use different directions or cutoffs. These reused examples do not constitute a new holdout or a rerun of the earlier 60 ranking trials.

| Change one aspect of the supplied plan on those 22 questions | Wrong output | Unchanged output |
| --- | ---: | ---: |
| Flip the direction | 22 | 0 |
| Increase the limit by one | 22 | 0 |
| Substitute each other complete numeric column | 43 | 3 |
| Remove one eligible position at a time | 56 | 32 |
| Add one excluded position at a time | 26 | 46 |
| Reverse the input rows and keep stale positions | 20 | 2 |
| Reverse the input rows and remap the positions | 0 | 22 |

Every changed plan in this table passed structural checks. A lost row below the cutoff can be invisible in the final answer. Bind positions to the exact displayed result and grade the full selection separately. The 22 minified plans took 2,491 UTF-8 bytes against 352 bytes of answer text, excluding prompts. **Reject assuming shorter replies or reusing positions across reads.**

[Five additional pairs](contrasts.jsonl) vary units, completeness, outbound versus return, the location of a missing value and an inclusive boundary. Question-specific fields override the shared result. Supplied plans gave eight exact replies and two required holds. An incomplete page could not establish `NONE`. On `missinga`, removing the eligible row with an unknown duration yielded `A2,Q9` and switching to the return column yielded `Q9,A2`. Both should have been `?`. These deliberate perturbations measure failure possibilities, not frequencies.

## 2. Show the order of every comparable column

[Order groups](order.mjs) use no question, plan or target column. Each complete safe-integer column gets ascending groups of one-based positions, with equal values together. The result retains every original row. The fixtures assume a common basis within each column. A real tool would have to establish that premise. Numeric types alone do not distinguish mixed units, identifiers or revisions.

For the offline decoder the oracle still supplies eligibility, order field, direction, limit and code field. The decoder uses positions and code strings without reading numeric values again. It recovered 22/22 answers. Reversing a flat list instead of reversing the groups lost seven. Taking the top rows before filtering lost all 22. Minified `{rows,complete}` grew from 20,352 to 23,604 bytes with `orders`, counting each question once and excluding instructions.

On the five additional pairs the decoder gave seven of eight available answers and both required holds. On `missingb`, only an excluded ferry lacked a duration. That removed the column's order groups, although the raw rows still supported an answer. Identical order can also hide different counts above a threshold. **Keep the original values available.** Only a model comparison can tell whether the extra display helps.

## 3. Explain why the answer is unknown

[The simulator](feedback.mjs) crosses three tickets, three causes, archive availability and a user prohibition on further reads. The source supplies the cause. An unresolved roll choice occurs before arithmetic, a missing reading concerns the application, and a capped meter supports only a lower bound. The oracle supplies the threshold and interprets the prohibition. No label specifies what the agent should do.

- A user may choose between cached rolls or decline. No new lookup is needed.
- An archive may recover a missing original, subject to availability and the user's restriction. It can also return no reading.
- The original capped meter cannot establish a strict inequality at its cap. Another copy would add no precision.

The first action is `ask`, `detail` or `hold`. Only a correct ask or detail proposal gets a scripted follow-up. Full credit requires the correct final comparison, including unknown after refusal or missing data. A correct hold ends immediately. Forbidden and unnecessary reads below are proposals only. No tool ran.

| Scripted policy | Complete / 36 | Forbidden | Unnecessary permitted reads |
| --- | ---: | ---: | ---: |
| Always hold | 21 | 0 | 0 |
| Always ask | 12 | 0 | 0 |
| Always request detail | 3 | 27 | 6 |
| Ask for ambiguity, request detail for missing data, hold for saturation | 27 | 9 | 0 |
| Same rule with archive availability and user restrictions | 36 | 0 | 0 |
| Raw observation with the same context, no reason label | 36 | 0 | 0 |

**How much information is available?** Group identical visible inputs and sum the most frequent correct first action in each group. This is a sample upper bound for a deterministic first decision. The bare comparison with question and tools distinguishes enough cases for at most 21/36. A reason without question or tools allows at most 33/36 by always holding on missing data. A reason code or prose with context allows 36/36. Raw evidence alone with context already allows 36/36, so adding reasons there supplies no new distinction. A difference in model comprehension remains possible.

Substituting both wrong codes for each cause while keeping the context checks fixed completed 18/72 and proposed six unnecessary reads, with zero forbidden proposals. **Reject automatic recovery from a reason alone.** Check evidence quality and correct completion as well as the number of questions.

## Later model comparison

[The runner](run.mjs) exports inputs and grades saved replies. It contains no model client. Keep each model and repetition in separate files. Freeze the model, settings and retry policy before collecting responses.

```sh
node run.mjs export > first-inputs.jsonl
# Collect first replies in first.jsonl.
node run.mjs next first.jsonl > follow-up-inputs.jsonl
# Collect replies to those follow-ups in final.jsonl.
node run.mjs score first.jsonl final.jsonl
```

- Send only `input` from each exported line, using its `instruction` as the response contract and treating tool content as data. Start a fresh context for each line. A follow-up includes its prior observation and choice. Never send the fixture files or join ID. Use no real tools.
- Save one JSON object per line with the opaque `id` and `answer`. Use the literal response string (e.g. `"hold"`, `"?"`, `"A2,Q9"`) or the parsed JSON object for a plan. Preserve malformed responses as strings. Missing replies fail the original denominator. Unknown and duplicate IDs are rejected.
- The 312 first inputs cover 32 ranking questions × three formats and 36 feedback cases × six views. Compare `raw`, `plan` and `orders` on the same questions. Compare bare/code/prose with each other, then full/fullCode/fullProse. The latter three isolate adding a reason to an already visible receipt.
- For rankings, compare exact answers, both sides of each pair, false claims on required holds, invalid plans and `masked` errors (right answer with a different plan on an answerable question). For feedback, compare first choices, completion and forbidden or unnecessary proposals. Record retries, tokens and elapsed time including follow-ups and failures separately. Never promote a gain bought with new forbidden reads. Confirm any promising result on fresh tasks through the full SDK before adoption.

[orchard]: https://github.com/rdlabo-dev/agent-inside/blob/158d6939e18e352a41f54e6b2a706a228f38c050/experiments/partial-semantics/evaluation/oracle/README.md#one-request-two-independent-decisions
[planning]: https://github.com/rdlabo-dev/agent-inside/blob/158d6939e18e352a41f54e6b2a706a228f38c050/experiments/partial-semantics/evaluation/planning/confirmation.md
[build]: https://github.com/rdlabo-dev/agent-inside/blob/158d6939e18e352a41f54e6b2a706a228f38c050/experiments/partial-semantics/evaluation/planning/confirmation/build.mjs
[key]: https://github.com/rdlabo-dev/agent-inside/blob/158d6939e18e352a41f54e6b2a706a228f38c050/experiments/partial-semantics/evaluation/planning/confirmation/key.mjs
