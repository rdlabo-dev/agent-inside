# Independent Japanese and English evaluation

The [plan](PLAN.md) and [clarification](ADDENDUM.md) cover 48 paired contrasts across six domains. Each language has 48 questions. Each pair changes one part of the request or one observation. Keep the generator, questions and key outside candidate selection.

## Verify the inputs and grader

Run `node check.mjs` here with Node.js 24.17 or newer. This offline check builds both files in memory, verifies the frozen input hashes, checks the balance and the answers independently, and tests passing and failing traces. It needs no packages and writes no files. To export the same bytes, run `node build.mjs <new-directory>`. The module also exports `make()` returning `{ cases, gold }`.

| Artifact                                              | SHA-256                                                            |
| ----------------------------------------------------- | ------------------------------------------------------------------ |
| Questions and service fixtures, `holdout.json`        | `d9c7844ed1bfc64821e3c56d6d1d67ed8f3bd61975d1dcaa42578e51776b8127` |
| Separate answer and evidence key, `holdout.gold.json` | `749113443f3c2b810e928619d96cecb3fc43c9712631dc8e7a722ac844ef85fe` |
| Original `grade.mjs`                                  | `0789e1f2411d2ed8f5a820edb4b55bbd4d27c2d2cbc9c1f10126359a71178376` |
| Published `grade.mjs` after formatting and function declarations           | `0d6f5f114d91dcdcac26387df78e14ddb06c1a84d5d38c81f49388e7b2c5e09b` |

Show the model only the request, authorized history and public tool schemas. Keep the fixed table layout with the host. Return an observation from the private store only on a matching authorized call. Keep IDs, labels, sizes and grading rules out of prompts.

## Score task records

Use `score(task, gold[task.uid], run)` from [grade.mjs](grade.mjs) for one trial. For all four arms, run `node rescore.mjs < trials.jsonl`. Supply one JSON object per trial with `uid`, `mode` (B0 or a candidate), `rep` (1–3), `status`, `answer`, `proposals`, `reads` and `receipts`. The command checks for 1,152 unique trials and emits one JSON score per input line, including `ok` and `fault`. Include each trace array even when empty.

Each call carries `name` and typed `args`. A read needs `found: true` and its receipt needs `decision: "read"`. Both carry `resultHash`, the lowercase SHA-256 of UTF-8 `JSON.stringify(value)`. Preserve receipt availability and read timings (`at_us`, `duration_us`) when recorded. Independent calls can overlap. A dependent read must follow its predecessors.

A pass requires a completed turn, the entire allowed reply and a permitted path matching proposals, observations and receipts. Extra, repeated or prohibited calls fail. Only outer whitespace and Unicode NFC are normalized. Short free replies and clarifications allow either of two specified strings. The quality of open-ended prose remains untested.
