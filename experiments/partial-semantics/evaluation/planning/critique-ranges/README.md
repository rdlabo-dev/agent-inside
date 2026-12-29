# Supplemental range and evidence checks

This post-lock audit was designed with the 200 synthetic questions, their keys and four known null cases in view. [The protocol](protocol.md) was hashed before inspecting generated plans for this audit. It leaves the original experiment unchanged.

From this directory, run the supplied B6 and deliberately faulty controls with Node 24. The second command also replays structural plan exports if available. The default command checks the control rows and the full statistic table without writing either file. Raw model responses and retained plan exports are outside the repository.

```sh
node run.mjs
node run.mjs luna=../reports/luna/plans.jsonl terra=../reports/terra/plans.jsonl
```

**Scope.** There are 160 single-read requests, including 140 tables. We omit 20 joins and 20 clarification requests. Each panel and arm has 480 eligible slots across three repetitions. `missing` means no snapshot in that slot. `excluded` means the read path failed or the source differed. We check the payload digest and rerun only matching plans. Inputs use `uid,rep,mode,source,hash,correct,plan,applied`, where `correct` records the read path check. No model or final answer enters the replay.

**Reading [summary.csv](summary.csv).** `original_ok` and `passed` count matching plans that passed the original or every probe in the indicated group, respectively. `all` includes the original and excludes the out-of-schema `malformed-id` stress test. Probe counts are correlated. An incorrect value, unsupported computation on a required stop, unnecessary abstention and invalid plan are reported separately. `applied` covers recorded direct execution or enrichment. Its two failure columns separate original errors from plans passing the original and failing a mutation. Controls have no recorded applications.

We compare the keyed value or ordered projected fields. For changed inputs we construct expected values from the requested bounds, flag and order. Prose projections include the declared evidence columns. Equal aggregate values can hide different contributors. We do not grade rendering, explanations, access control or how a fresh plan would respond.

**Controls.** B6 passed 156/160 suites. The same four unnecessary abstentions occurred on the original, its reversal and the isolated row. In `vR014a` and `vR064b` a false flag already excludes the row under AND. In `vR034b` and `vR084a` a true flag includes it under OR. Flipping one endpoint at a time produced 120 wrong controls. The original values alone missed 50, including 20 matching required stops. The boundary probes detected all 120. These engineered controls measure sensitivity to specific faults.

**Fixture limitation.** [stats.csv](stats.csv) lists 57 of 112 complete, unique-code, per-item observations whose visible review minutes total 130–217, exceeding the unused edition statistic of 129 across all submissions. These cover 31 pairs and include two draft observations. The discrepancy assumes shared populations. No keyed path uses that statistic. Replacing it in a local copy leaves the authorized payload identical. This check says nothing about agents that might request the distractor.

## Could a strict calculator explain the losses?

We specified a [separate diagnostic](null-study.md) after seeing the Luna confirmation panel and before reading the Terra or additional challenge outcomes. A known false predicate can settle an AND even with a second unknown. A known true predicate can settle an OR. We changed only [how an explicitly nullable filter operand is checked](nullable.patch). Requests, plans, reads, required outputs and the original live results stay fixed.

With Git and Node 24 after the local calculator build, run `node check-nulls.mjs`. The script applies the change in a temporary directory, then removes it. It tests 72 combinations of truth values, order and negation, eight mandatory rejections and the 160 single-read reference cases. The originally matching 156 stay correct and the other four become answerable.

The wider [mutation suite](../failures.md) had a different sensitivity from this interval audit. A supplied plan passed only 82/160 entire suites under the original strict check. With short-circuiting it passed 160/160. There were 84 changed outputs, counting four original cases, their four reversals and 76 immaterial nulls on perturbed inputs. These overlap by question. A complete suite requires every in-schema perturbation to pass.

See [all panels](../nulls.csv) and [each changed computation](../null-changes.csv). `orig/now` compare correct calculations or required abstentions on the initial observation. `all/allNow` also require all the data probes. `Form` adds the requested rendering. `forcedAnswer` counts new computations where the reference required a stop, `wrongOutput` newly computed values that fail the reference check and `wrongOriginalDirect` new wrong direct answers on original inputs. `rep=0` is the supplied plan, tested once per question. The supplied row is shared across the two models. The scripts do not impute the missing final model response or any change in end-to-end score.

On generated Short plans the new rule changed no original Luna computation from wrong to right. It enabled one extra correct original local answer on Terra. Across the entire mutation suite it also enabled **two new wrong computations on Luna Short and one on Luna Hybrid**, all on changed inputs. One of those three would have rendered directly. A different operand could settle membership under a mistaken model predicate. There were no new wrong direct answers on the original observations. Relaxing the evidence rule can help a correct plan and expose errors in an incorrect one.
