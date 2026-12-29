# Looking for counterexamples to our decisions

The original selection, confirmation questions, thresholds and outcomes stand. We specified this extension during Luna confirmation, after exploration and before inspecting confirmation scores or trying the new prompt on a model. We will report all arms, including failures. The separate [static controls](critique-static/PLAN.md) have their own earlier plan. No model grading or product changes.

## Claims to challenge

1. **Generating a plan cannot help.** The earlier schema asked the model to repeat static layout information. A narrow optional plan on tables with a host-declared layout may recover the benefit. Give it favorable inputs with exact short answers and many rows inside the evidence limit. Also test small tables, distractors, partially retrieved data and requests to stop. No external benchmark questions.
2. **Every changed wrong read must be caused by planning.** Check the identical model treatment on the 200-question confirmation panel. C5 has no eligible direct read. Compare serialized requests, read scope, outcomes and costs. Also check the B0 and B6 prefix. Do not waive safety violations.
3. **The positive controls prove the checker works.** Exercise both equivalent and wrong plans, literal paraphrases, requests, cancellations, quotes and conditional reads. Measure abstention separately. Never dispatch a service call in these offline tests.
4. **The supplied plan is a universal upper bound.** Change boundaries on intervals with repeated fields, use nonzero witnesses, explicit rank ties and nulls. Test both the supplied calculation and all matching generated plans against independent results. Report missing plans separately. Do not impute a model answer on abstention.
5. **One average suffices.** Report leave-one-domain, language, question family and repetition out on the full confirmation study. Identify sign reversals. Compare total tokens with tokens per pass. Keep pending judgments, p95, HTTP retries, backoff and both sides of every counterfactual pair. Use actual elapsed time for primary speed comparisons. Show timing and read noise separately.

## Additional live counter-test

Cross four new domains, four languages and four contrasts. Each pair has two sides and three repetitions. Use Luna and Terra through Login with ChatGPT, the original SDK, initial instructions and five-step limit. There are 128 fixed-answer cases (64 pairs). Balance 6 vs 120 rows and 1 vs 8 candidate tools. Test a sum with a strict or inclusive threshold on another field, ranking with explicit ties and direction, incomplete vs complete evidence, and explicit withdrawal vs lookup. A wrong destination, missing observation or extra read fails even when the text matches.

| Arm | Question it answers |
| --- | --- |
| B0 | How well does the original SDK work? |
| B4 | Does repeating the short schema become worthwhile on favorable inputs? |
| B5 | What changes when only list tools get the full grammar? |
| B5L | Can a host fill only absent list, ID and completeness roles on the same B5 plan? Conflicting explicit roles are rejected. |
| H0 | What does it cost to request a simpler table plan and discard it? |
| H3 | Can that same plan answer directly? The host declares layout. The model still chooses the tool, arguments, field, predicates, comparison, order, count, aggregate and answer type. |
| B6 | How much value does a supplied result plan offer on the same SDK observations? |

The host contract is deliberately favorable and narrower than the original prompt. The three roles are static across utterances. They contain no answer, user values or observations and grant no permission. This moves work to the app. The reduced optional grammar supports a single-column list or one aggregate. Keep the original calculator and abstain on unhandled plans. No extra generation to repair the plan. Freeze the grammar and fixtures before either model sees them. Do not optimize prompts after collection.

The budget is 5,376 additional logical paths. Within each question and repetition, shuffle the four independent primary paths B0, B4, B5 and H3. Run their matched controls B6, B5L and H0 after the primaries. A control may reuse only its parent's exact serialized request on the same question, repetition, occurrence and model. The four primary paths do not share responses. Count every call and retry against each logical path. Time the four primaries independently with a six-worker limit and no pacing except backoff. For the three dependent controls sum observed service and local execution time. Do not use control timing for adoption.

Primary comparisons are H3 vs B0 on the entire panel and on all 120-row cases, separately per model. Measure task success, tokens and median time. Report paired 95% intervals and simultaneous Bonferroni intervals across those 12 contrasts with 40,000 pair bootstrap samples. Keep the thresholds of +5 percentage points for accuracy or a 15% reduction in tokens or median time with a non-inferiority margin of one percentage point. No adoption on unresolved safety or wrong disclosure. An interval crossing zero is inconclusive. Local gains can narrow a rejection even if no candidate passes every gate.

Also show B5L vs B5, H3 vs H0, B6 vs B0, B4 and B5 vs B0. Report size, number of tools, wording, language, domain, contrast family, size by tool count, repetition and pair success. These subgroups are descriptive. Report direct answers, wrong ones and abstentions. A plan must also survive data changes to support a claim about meaning. Keep these results separate from the locked 200 questions.
