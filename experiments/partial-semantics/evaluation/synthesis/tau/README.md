# What transferred to 30 English τ²-bench tasks?

**No table plan or result display intervention activated in 1,575 agent requests.** The bridge exposes tool inputs and returns text or null. It supplies no table declaration. We kept the released interface unchanged. The [frozen sample](manifest.json) could test the first-request wording and run-to-run variation. It cannot validate the [synthetic ranking](../README.md).

After freezing the finalists, we used the same ten English tasks per domain for all four methods, one conversation per task and method with no response sharing. The released simulator and scorer produced [120 scored trials](trials.csv) without missing or unscored outcomes. Every reward was zero or one. With ten scored tasks per domain the partial requested score equals the pass fraction. The [official aggregation](methods.md) and [protocol](protocol.md) apply only to this sample. No leaderboard claim or Japanese translation.

## Outcomes and cost

| Method | Airline / 10 | Retail / 10 | Telecom / 10 | Total / 30 | Gained / lost vs SDK | Agent calls | Agent tokens | All calls | All tokens | Conversation median / p95 (s) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| B0 | 4 | 8 | 2 | 14 | — | 372 | 2,213,799 | 597 | 2,699,412 | 39.84 / 82.97 |
| P-B5L-MN | 4 | 8 | 4 | 16 | 4 / 2 | 385 | 2,343,735 | 669 | 3,066,020 | 46.59 / 97.63 |
| P-H-MN | 4 | 7 | 5 | 16 | 4 / 2 | 397 | 2,425,460 | 660 | 3,048,418 | 45.07 / 84.03 |
| H-MN | 6 | 6 | 3 | 15 | 3 / 2 | 421 | 2,535,654 | 680 | 3,127,316 | 51.89 / 84.02 |

**The four names represent two request policies here.** For a fixed history, H-MN sends the same request as the SDK. Their scores differ on five tasks. Both P variants remove the same 44 bytes on the first generation of each user turn (151 and 152 edits respectively). They tie overall but disagree on six tasks. [No later request was edited](activation.csv). The run order was B0, P-B5L-MN, H-MN, P-H-MN. Sampling, simulator decisions, divergent histories, cache reuse and service conditions all vary. The two extra passes cannot be attributed to the plan or reliably to the prompt.

The six-request cap covered agent, simulated user and official judges combined. Their [2,606 requests](usage.csv) used **11,833,366 known input and 107,800 known output tokens**. One B0 agent HTTP 504 had no usage record. Its task recovered and was scored. B0's token counts are lower bounds. No method reduced observed token totals or the median saved conversation time vs B0.

Time here includes the simulated user, excluding subsequent grading. All failed calls remain in service accounting. The B0 bridge recorded one duration (60.176 s) that could not be matched to a retained agent message. Its specific task is unknown. [Per-task costs](task-costs.csv) and [arm totals](arm-costs.csv) separate these clocks.

## What did the agents repeat?

The [conversation audit](tau-actions.csv) found 158 repeats among 969 tool executions. All crossed user turns. Identical arguments produced the same content 136 times and different content 22 times. Three repeats involved tools identified as writes by the reference metadata. No estimate of safe skips or duplicate state changes follows from counts alone.

| Method | Executions | Same tool and arguments | Same content on repeat | Repeats on identified writes | Tool errors | DB differences outside scoring / checks | Of these, task passed |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| B0 | 230 | 36 | 30 | 3 | 9 | 9 / 10 | 1 |
| P-B5L-MN | 234 | 29 | 25 | 0 | 5 | 7 / 10 | 1 |
| P-H-MN | 244 | 38 | 32 | 0 | 6 | 7 / 10 | 2 |
| H-MN | 261 | 55 | 49 | 0 | 10 | 8 / 10 | 1 |

The additional database checks relate to telecom tasks only. Five official passes had a disagreement on a check outside the reward definition. This observation cannot establish a wrong action or a grading error. An official pass alone does not certify authorization, approval or disclosure.

## Recheck the evidence

From this directory, `python3 verify.py` validates the seven CSVs against the frozen IDs and checks the [requested scores](outcomes.csv), costs, timing, request changes and domain sums. Use `node hook.mjs` after the [offline build](../data.md) to check the transformation for a fixed history. Neither command contacts a model.

## Reproduce the task selection

The [study plan](../PLAN.md) reserves τ² for external confirmation after selection. See the [run protocol](protocol.md) and [scoring and resource accounting](methods.md). This directory reproduces the **30 selected task IDs** offline.

Use a local copy of the [text-v1 release](https://github.com/sierra-research/tau2-bench/blob/9daa383b5fe51615248e320759c86a9e100ba5fa/data/tau2/benchmarks/text.json) at commit `9daa383b5fe51615248e320759c86a9e100ba5fa`. From this directory, replace `TAU2_ROOT` with the folder containing `data/tau2` and `src/tau2`.

```sh
python3 sample.py TAU2_ROOT
```

The [standard-library script](sample.py) checks the original [manifest](manifest.json), release frame, three ID lists and pinned evaluator sources. It derives the sample from all 50 IDs per domain, compares the IDs and order with the manifest, and prints one-based release positions. Any mismatch exits with an error.

```text
airline 10/50 [1, 5, 8, 9, 11, 21, 24, 26, 41, 48]
retail 10/50 [3, 6, 10, 15, 22, 31, 32, 34, 40, 49]
telecom 10/50 [1, 2, 3, 6, 12, 22, 29, 40, 42, 48]
```

The check reads only the listed files. It does not execute upstream code, load task text, replay conversations or contact a model. The integrity check covers only the pinned files.
