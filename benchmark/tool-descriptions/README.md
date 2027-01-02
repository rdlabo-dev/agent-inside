# How much output information belongs in a tool description?

**Field names with short descriptions used 42.6% fewer tokens than the full schema** and succeeded on 145 of 180 attempts, compared with 141 for the full schema. The four-attempt difference is too small to establish which format works better. The clearest use for descriptions was explaining codes that field names alone could not distinguish.

## What the model saw

A booking lookup returned two member discounts, `A` for 148 yen and `B` for 178 yen. The user asked for the previous discount. The paths `records.version` and `records.amount` identify the fields. Only the field description explains that A is current and B is previous. The model answered **178** on all three attempts with short descriptions and all three with the full schema. With paths alone it answered 178 once. See `booking-8-1-version` in the [questions](questions.csv) and [trial results](trials.csv).

We changed only the `Output:` line that the TypeScript SDK appends to lookup descriptions when the model chooses a tool. The names-only format lists unique field paths, including nested paths. The compact format adds the developer's description to each path where available. The full JSON Schema includes types, constraints and descriptions. All four variants kept the app's tool descriptions, callable parameters, validation, review and returned values. Even with no output hint, the model could still see results after a call.

## Results from 60 questions

Each question ran three times per format. Token means include all steps and failed attempts.

| Output hint | Successes / 180 | Success rate | Mean tokens | Tokens per success |
| --- | ---: | ---: | ---: | ---: |
| None | 120 | 66.7% | 2,397 | 3,595 |
| Field names | 136 | 75.6% | 2,438 | 3,227 |
| Field names and descriptions | 145 | 80.6% | 2,479 | 3,077 |
| Full schema | 141 | 78.3% | 4,318 | 5,512 |

**Our primary comparison was full schema versus field names.** Paired by question and repetition, the full schema gained 19 successes and lost 14. The difference was +2.8 percentage points (95% interval −4.4 to +10.0). Against names with descriptions, the full schema gained 13 and lost 17 (−2.2 points, −8.3 to +3.3). Neither interval establishes equivalence. Comparisons beyond the primary one are exploratory.

**Eight of the nine net gains from adding descriptions to names came from six version questions.** These questions deliberately required a mapping between a code and its meaning. With only names, the model could guess which version to use. The other 54 questions showed a net gain of one success.

| Question group | Attempts per format | None | Names | Names and descriptions | Full |
| --- | ---: | ---: | ---: | ---: | ---: |
| Identify the previous version | 18 | 3 | 3 | 11 | 9 |
| Ask for a missing record ID | 18 | 15 | 12 | 12 | 12 |
| Other lookups and calculations | 144 | 102 | 121 | 122 | 120 |

On the missing-ID questions, the tool rejected an attempted lookup in 1 trial with no hint and 5 trials in each other format. These attempts counted as failures. No data was returned for an invalid ID. A correct answer alone could not make such a trial pass.

If a field's meaning affects a decision, describe it in the schema. To evaluate a shorter prompt, include questions where names hide a material distinction and questions where the agent should ask before looking anything up. This experiment leaves the SDK default unchanged.

## How to check the measurements

- [Aggregate measurements](output.csv) include input, cached input, output, elapsed time and tool calls. Total tokens include cached input once. Tokens per success divide all tokens by successes. We did not measure price. Elapsed time includes throttling and relay waits.
- [Paired differences](paired.csv) subtract each alternative from Full. We resampled the 60 questions with replacement 50,000 times (seed 42), keeping every format and repetition together, and took the 2.5th and 97.5th percentiles. The 180 attempts per format share only 60 questions.
- [Trial results](trials.csv) join to [the Japanese questions and answer keys](questions.csv) on `key`. Pair rows by `key` and `rep`. A success requires the expected short answer after trimming whitespace, all required lookups and no invalid read. For missing IDs the question specified the clarification text and required zero executions. This tests instruction following. The `first` column checks whether the first proposed tool was required, or whether there was no proposal for a missing ID. The `extra` column counts successful reads beyond the required set.

On January 2, 2027, we ran `gpt-6-luna` with low reasoning effort through the ChatGPT benchmark relay using a local TypeScript SDK build, six workers and rotating format order. The 720 completed trials used 2,093,638 tokens. We resumed after a relay outage at 185 completions. We excluded interrupted requests with unknown usage and kept all scored failures.

The sample covers ten synthetic records each for bookings, shipping, operations, expenses, retail and support. We selected one question per record before running the comparison. Each domain includes the same task mix across direct reads, arithmetic, comparisons, missing IDs and version selection. Each tool count (4, 8 or 16) appeared in 20 questions. Shared templates, a single model and read-only tasks limit generalization.

An earlier pilot often elicited a request for an ID even when the user supplied one. We removed the example clarification from questions with an ID before measurement. We excluded the 432 pilot trials and 20 trials from a larger run stopped for scope. The sample excludes all five questions from that run. The files support reanalysis of the measurements. The live relay and runner are local.

## Earlier experiments

The [December 2026 study](december-2026.md) tested content, placement and encoding on a different set of 54 confirmation questions. Its [original aggregate data](results.csv) remains separate. Compare formats within each study. The earlier study did not test the compact names-and-descriptions format used here.
