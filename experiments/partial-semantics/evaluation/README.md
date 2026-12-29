# Offline evaluation

From [the experiment directory](..), run the parser on two synthetic sets with Node.js 22 or 24. If you have already built `dist/partial.wasm`, skip the first command.

```sh
node build.mjs
node evaluation/run.mjs
```

The runner uses Node's standard library, reads local files and prints the scores. It makes no model calls, network requests or tool invocations. The build needs the Rust toolchain described in the [experiment README](../README.md).

## What the numbers mean

| Text subset                    | Correct facts | Predicted | Expected | Precision | Recall |
| ------------------------------ | ------------: | --------: | -------: | --------: | -----: |
| All 320 texts                  |           566 |       593 |    1,070 |    95.45% | 52.90% |
| 160 specialist texts (`novel`) |           284 |       296 |      539 |    95.95% | 52.69% |

The mean of the four language recalls is **53.12%**. Exactly 96 of 320 texts recovered the entire expected set with no extras, including 43 empty sets. Among texts with at least one expected fact, just **53 of 272** matched completely. Precision counts correct predictions among emitted facts. Recall counts the same hits among all expected facts. A missing denominator displays as `n/a`. The breakdowns overlap, so their rows cannot be summed together.

**Field matching abstained on all 192 examples**, including all 128 with a determinate answer. This limits the current experiment to diagnostics. A missing prediction cannot establish that an argument is valid or that a requested action is safe.

## Cases and scoring

Separate agents authored and labeled these synthetic cases from the scoring rules before running the frozen candidate. They had no access to its code, prior examples or results. The two files contain no user logs or third-party test data. Treat the published fixtures as regression examples. Use fresh cases to test generalization after changing the parser.

- [graph.jsonl](graph.jsonl) has one text per line. Each language (Japanese, English, Spanish and Simplified Chinese) has 40 user utterances and 40 tool descriptions. Half of each group covers everyday situations, half covers specialist domains chosen in advance. The latter may still contain familiar words. There are 48 deliberately empty labels in total.
- [links.jsonl](links.jsonl) groups 128 utterances by tool to store each of 98 schemas once. Each of 64 pairs differs in one value and has opposite labels. Another 64 cases lack enough evidence. In each language the examples split evenly between arguments and observations. Paired values are correlated.

For text, the parser receives only the original text and its source. The runner scores sets of `[relation, left, right, mode]` per text. It keeps strong and supported evidence, including a repeated fact only once. It projects actions, targets, quantities, times, comparisons, negations and references. It excludes a unit used as a denominator from standalone quantities. Target labels ignore surrounding whitespace and ASCII case. Numeric, temporal and comparison values normalize full-width digits. The mode must match. Weak pronoun cues earn no credit. A fact match does not measure scope, ordering or the resolution of a reference.

For field matching, the runner registers the tool name and schema, observes each value separately and calls the matcher with that observation and the text. It withholds the expected decision and JSON Pointer from the parser. The runner counts a prediction as correct only when both match. Input cases compare the specified argument, while output cases check whether a condition holds. An abstention earns no correct prediction, even on an ambiguous case. No answer authorizes a write.

## Limits of the result

The goal was at least 99% precision overall and on the specialist subset, with recall and language-macro recall of at least 40%. Both precision targets were missed. The earlier parser scored 623/702 correct predictions on the same texts (88.75% precision, 58.22% recall). The stricter version made fewer errors and also lost 57 correct facts. Exact sets fell from 112 to 96. It missed 33 of 69 negations and introduced three false ones.

The published prototype simplifies the frozen experiment and rejects additional incomplete unit and time comparisons. It reproduced the frozen outputs on the two sets here. The [unit tests](../tests/graph.mjs) cover additional behavior, including ambiguous fields and comparison boundaries. They are excluded from these scores.

### Checks on external data

These are separate, limited projections measured locally with the research builds. Each uses a different denominator. They are unsuitable for comparisons with official task scores. The datasets and their evaluation scripts are outside this folder.

| Source                                                                                                                                                          | What we could check                                                         | Observation                                                                                                                                            |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| [SGD and SGD-X](https://github.com/google-research-datasets/dstc8-schema-guided-dialogue/tree/e852981ae34990f4358979625854259302feaa78)                         | 38 intents, original descriptions and five variants                         | The schema reader preserved 5,334/5,334 projected structural facts. Against our own action labels, only 4/38 intents matched across all six phrasings. |
| [UD PUD](https://universaldependencies.org/u/dep/nummod.html)                                                                                                   | Numeral and head spans in 4,000 texts across four languages, release 2.19   | 294 correct among 388 predictions for 797 expected links.                                                                                              |
| [MTOP](https://aclanthology.org/2021.eacl-main.257/)                                                                                                            | Six action groups covering 5,717 of 7,384 English and Spanish test examples | 888 correct among 1,093 predictions. Recall was 15.53%.                                                                                                |
| [UCCA and UD English EWT](https://aclanthology.org/N19-1047/)                                                                                                   | Exact action and direct object head positions in 535 test sentences         | 0/133 aligned pairs recovered. Five of six predicted pairs could not be scored.                                                                        |
| [SMCalFlow 2.0](https://github.com/microsoft/task_oriented_dialogue_as_dataflow_synthesis/tree/bbd16fe69687b1052a7b5937ee7d20b641f2e642/datasets/SMCalFlow-2.0) | Isolated validation turns with an unambiguous revised hour                  | 131/141 retained the time. Only 30 also retained its span and a time link to an action.                                                                |

In separate synthetic checks, filtering tools by action and target discarded 2 of 36 required choices. Replacing descriptions lost facts in 15 of 39 parsed descriptions. A history compression rule saved 22 of 732 tokens while accepting five incorrect summaries. On 48 answers, a partial verifier made 27 decisions, three wrong. Keep these uses out of routing, summaries, approvals and automatic grading.
