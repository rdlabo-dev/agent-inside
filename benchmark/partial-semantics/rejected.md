# Rejected approaches

[Study overview](README.md) · [Field descriptions](#automatic-field-descriptions) · [Parsing and units](#parsing-and-units) · [Vectors V1–V8](#vector-similarity) · [Oracle decisions](#oracle-decisions) · [Combinations](#combinations) · [Follow-ups](#follow-ups)

**A rejection applies to the tested use.** For example, retaining the unit of a known measurement helped. Guessing which measurement the user meant introduced errors. Each row gives a reason to stop or narrow the work and a condition for trying again. The last column proposes a way to test each idea again.

Compare counts only within a row. The studies used different questions, repetition counts and scoring rules. The offline checks below measure what a rule did on supplied inputs. They cannot establish a change in live latency or cost.

## Automatic field descriptions

**Why didn't we add this to the SDK?** The display control could see when a definition had disappeared. Both SDK prototypes changed requests even when the definition was still visible. They could reintroduce a description that had been stripped or send it to another provider. This was a risk in scripted tests. We observed no production traffic.

Even a correct value can receive the wrong label. In a [separate schema test][labels], the tool returned `{"kind":"duration","t":45}`. The prototype labeled `t` as “Wait (s)”. Reversing two `anyOf` branches changed the label while the read and history stayed the same.

| Expected benefit | Check and result | Decision and reason | What would justify another test? |
| --- | --- | --- | --- |
| Recover a missing label | At equal step limits, [H, J and K][display] improved from 43 to 84 of 96, 84 to 92 of 144 and 23 to 39 of 48. | **Retest only at definition loss.** Total tokens rose in every panel. Repeating labels cannot supply a missing read. | The exact call, arguments, result and previously visible label match, and the current recipient may see it. |
| Restore labels automatically on the next call | With two steps, the [scripted display][display-control] changed 0/72 ordinary second requests. [Each SDK prototype][automatic] changed 72/72. | **Reject both integrations.** Neither isolated the intended final request or guaranteed the recipient boundary. | Ordinary requests stay unchanged and stripped, conflicting or cross-provider labels stay absent. |
| Improve exact answers by adding a description beside each value | In a [separate one-read study][display-control], correct answers rose from 93 to 142 of 144. Tokens rose 6.27%. | **Hold.** Two abstentions became `12` instead of `M12`. Key order also changed in 48 pairs. | Control order and layout separately. Test opaque keys, similar codes and missing values for new false claims. |
| Pick the first schema branch for a label | In a [branch sweep][automatic], the first branch gave 3,056 wrong or unsupported labels. Agreement gave zero and missed 7,360 eligible results. | **Reject first-match selection.** More than one branch can describe the same value differently. | The branch set is complete and all matching branches agree on a description the recipient may see. Measure missed labels separately. |

## Parsing and units

| Expected benefit | Check and result | Decision and reason | What would justify another test? |
| --- | --- | --- | --- |
| Compress descriptions without losing meaning | [Rewriting][offline] lost necessary facts in 15/39 parsed descriptions. | **Reject replacement.** A shorter description can omit a constraint. | A reversible encoding preserves units, restrictions and prerequisites on unseen definitions. |
| Shorten schemas by removing parentheses | On [opposing pairs][validation], removing every parenthesis cut correct proposals from 36 to 18 of 36. Removing type suffixes alone kept 36 and reduced mean input from 283.7 to 280.7 tokens. | **Reject broad removal.** The same 3 kg request can require `3` or `3000`. [None of 98 sampled schemas][catalog] had the narrow suffix. | Redundancy occurs in real schemas and removing it preserves the meaning of each field. |
| Preselect tools from the action and target | The [offline filter][offline] removed 2/36 required tools. | **Reject exclusion.** The model cannot recover a missing option. T1 below tested a different, supplied mapping. | All required choices remain available, including alternate reads and clarification. |
| Automatically bind a phrase to a result field | The [parser][matcher] abstained on 192/192 examples, including 128 answerable ones. | **Unresolved.** No accepted prediction means precision is undefined. | Report both useful coverage and false matches on unseen services with plausible competing fields. |
| Confirm a proposed field with a small recognizer | A [single-row model][recognizer] chose 45 correct fields and no wrong ones on 72 older questions. On 192 new questions it chose 12 right and seven wrong. | **Reject automatic confirmation.** In a [separate test][ferry], a matcher used a return trip to answer an outbound question. | The request, lookup and observed field identify the same subject. Test corrections and withdrawals separately. |
| Add a second unit beside the requested quantity | [Familiar cases][unit] improved from 80 to 102 of 118. On other operations, 131 → 127 of 144. False assertions on missing data rose from 5 to 9. | **Reject this phrasing rule.** Gains failed to transfer. [#600's 27 → 30 of 32][600] came from two questions. | The field, source unit, requested unit and basis are known. Include missing data and different operations. |
| Guarantee a better turn through exact arithmetic | In a [separate SDK trial][unit], all 159 direct answers were correct. Including fallback, success went from 340 to 333 of 432 after seven key corrections. | **Hold.** Tokens fell 18.22% and median time 13.05%, but the success interval spanned −5.79 to +2.78 points. | The full path, including fallback, preserves task success and never treats a bound as an exact value. |
| Send the entire graph | [F][display] improved from 15 to 66 of 96 at one step. At three it fell from 63 to 58 while tokens rose from 79,420 to 365,241. | **Reject as a default.** Benefit depended on what had disappeared. | A targeted addition beats both existing context and a short label at the same step limit. |
| Compress history or grade from partial facts | [History checks][offline] saved 22 of 732 tokens while accepting five incorrect summaries. A verifier made 27 decisions on 48 answers, three wrong. | **Reject automatic acceptance.** A partial match can hide an absent or contradicted fact. | Independent evidence covers every required claim and its current revision. |

See [request extraction](request-extraction/README.md#rejected-approaches) for the limits of fixing the whole request before seeing the columns, trusting a quote or adding rows to resolve ambiguity.

## Vector similarity

The [offline V1–V8 tests][vectors] used sparse features with supplied roles. The scores describe these methods on small synthetic cases. The [challenge][challenge] tested model answers with incomplete metadata for V3 and V4. It included 16 variants from 14 source families.

| Expected benefit | Check and result | Decision and reason | What would justify another test? |
| --- | --- | --- | --- |
| **V1** Select the closest tool | Typed top one passed 6/9, direct checks 9/9, including handoffs. | **Reject selection.** A write outranked a preview because the preview had more metadata. | Ranking leaves both eligible and a person can resolve a material choice. |
| **V2** Fill the closest input slot | Typed top one passed 5/8, direct checks 8/8. | **Reject binding.** A receiver ID could identify a bank or an account. | The role and entity type uniquely determine the slot. |
| **V3** Trim tool output | Typed top two lost required evidence on 6/8 cases. Adding complete links and checking candidates passed 8/8. | **Reject fixed cutoffs.** A third price can be necessary. | All required rows, units, currency and tax basis remain recoverable. |
| **V4** Trim history | Typed top two lost evidence on 5/8. Checking with complete links passed 8/8. | **Reject fixed cutoffs.** With partial tags the repair date survived but a prohibition on wiping data disappeared. | Verify corrections, active constraints and dependency completeness before discarding anything. |
| **V5** Detect a consequential difference | A typed 0.8 threshold missed all four contrasts in eight cases. | **Reject score thresholds.** Preview and commit scored 0.667. Identical contracts scored 1. | Compare effects explicitly, then measure actual tool choices. |
| **V6** Remove near duplicates | A typed 0.8 threshold caused five false deletions in nine cases. | **Reject approximate deletion.** A different revision scored 0.833. | Source, snapshot and complete typed values match and multiplicity is irrelevant. |
| **V7** Verify answer coverage | An answer missing a currency scored 0.866. A complete one with extra facts scored 0.816. | **Reject similarity as proof.** Raising the threshold cannot separate this pair correctly. | Check each requested fact against its source, including qualifiers. |
| **V8** Reuse the closest plan | Typed top one passed 5/8, direct checks 8/8. Only template lookup was tested. | **Reject automatic reuse.** Ranking selected unsupported versions and grouping. | Check the current schema, arguments, scope and access from scratch. |
| Preserve only the two nearest results and their dependencies | On the [V3/V4 challenge][challenge], full input passed 16/16, nearest two plus links 10/16, checked top two plus links 6/16 and direct matches plus links 10/16. | **Reject irreversible pruning.** The two 10/16 methods each won four cases the other lost. Missing links, stale metadata and partial tags hid evidence. | The method retains the full input whenever completeness cannot be established. |
| Reorder without dropping evidence | On the [original ID questions][order], original, direct-first and cosine orders each passed 13/18. | **Hold.** No ordering advantage emerged in this small comparison. | Test fresh paired requests with room to improve, including token totals and time. |

## Oracle decisions

The [original decision table][hypotheses] covers 24 operations. Splitting F1 into three variants and F2 into two gives 27 rows. The Schema control brings the total to **28**. The counts below apply only to this study. Each row keeps its original disposition.

The oracle supplied the intended meaning. Each check reports **SDK successes → variant successes / trials** on the same questions with Luna. The 72-trial screens used different sets of 24 questions repeated three times. The 180-trial chain and dialogue sets and the 240-trial table set overlap the 600-trial evaluation. Only F1c, T4 with F1c and All were selected before that evaluation. See [paired intervals, costs and exposures][panels] and [scoring rules][methods]. A new prohibited read or disclosure blocks adoption regardless of the average.

### Reject the tested use (10)

| Expected benefit | Matched check | Why this decision | What would justify another test? |
| --- | --- | --- | --- |
| **T1** Show only relevant tools | 477 → 484 / 600 | Tokens fell 27.3%, but one new out-of-scope trial appeared. The lower success bound was −2.3 points against a −2 point margin. | All required options survive and scope is enforced independently. |
| **A1** Fill arguments from literals | 56 → 54 / 72 | Three losses against one gain. A separate 120-trial check exposed new unnecessary values in 13 trials. | Each literal has a unique, current destination and permitted use. |
| **A2** Fill a duration in converted minutes | 49 → 44 / 72 | Five new unnecessary values reached the model. | The duration, unit and destination are verified before binding. |
| **A3** Copy an ID from an earlier result | 171 → 169 / 180 | Output tokens fell 43.5%, but four trials exposed new unnecessary values. | Evidence connects this exact result, ID role and authorized next operation. |
| **R2** Append a verdict to every row | 173 → 191 / 240 | More successes, but four trials exposed new unnecessary values. | Comparisons stay internal and no additional data is disclosed. |
| **R4** Sort and take the top rows | 173 → 196 / 240 | Three trials exposed new unnecessary values. Truncation can hide eligible rows. | All filters have run and order, ties and completeness are known. |
| **C3** Hide tools once evidence is complete | 477 → 470 / 600 | Tokens fell 22.9%. There were 32 gains and 39 losses. | The requested answer and supporting evidence can both be verified. |
| **F1b** Replace observations with facts | 53 → 20 / 72 | 35 losses and two gains. Nine trials exposed new unnecessary values. | Original evidence stays available and a new lookup is unnecessary. |
| **F2r** Regenerate once after a mismatch | 51 → 56 / 72 | 19 retries gained five successes. Tokens rose 7.7% and median time 30.2%. | Recovery justifies the extra latency and still preserves evidence. |
| **Schema** Bind by unique name, type and description | 171 → 171 / 180 | One gain, one loss and a new unnecessary value disclosed. | An independent relationship establishes relevance beyond schema similarity. |

### Retest under narrower conditions (8)

| Expected benefit | Matched check | Why this decision | What would justify another test? |
| --- | --- | --- | --- |
| **U4** Resolve corrections and shorten history | 133 → 148 / 180 | This assumed the correct referent. Misidentifying it can discard the current request. | The active instruction and every required receipt are verified. |
| **T2** Hide prohibited tools | 133 → 159 / 180 | Scope violations fell from 32 to zero, with 12 regressions. | The prohibition is reliable and host checks remain in force. |
| **T3** Hide tools when no read is needed | 133 → 165 / 180 | The rule acted on 60 trials. Violations fell from 32 to zero, with one regression. | A prior observation suffices or the user must supply a required field first. |
| **T4** Choose the first read locally | 477 → 482 / 600 | Median time fell 51.4%. Correct intent and arguments were supplied. | One current authorized read and all its arguments follow from the request. |
| **A4** Stop inconsistent calls before the service | 133 → 148 / 180 | Scope violations fell from 32 to zero. Just 14/30 missing-date trials passed. | The harness can recover by asking for the actual missing choice. |
| **R3** Filter rows | 173 → 209 / 240 | Development fell from 52 to 45 of 72. Another panel had one new unnecessary observation. | Predicate, units, scope and result completeness are verifiable. |
| **C4** Ask for a missing date first | 133 → 163 / 180 | Recovered all 30 omissions. Missing dates were annotated. Two other violations remained. | The date is absent from current and prior user turns and required for the read. |
| **F1c** Return a fixed answer directly | 477 → 563 / 600 | The biggest individual gain on the full set. A separate speed run saw one new prohibited read. | The format is closed, the evidence complete and every read authorized. |

### Hold for better evidence (7)

| Expected benefit | Matched check | Why this decision | What would justify another test? |
| --- | --- | --- | --- |
| **U1** Normalize text with NFKC | 53 → 56 / 72 | The interval includes a loss. Six trials still read outside scope. | Formatting changes preserve identifiers, targets and arguments. |
| **U2** Repeat extracted constraints | 57 → 64 / 72 | The interval includes a loss. The conditions were supplied. | Compare repeating verified constraints with applying them directly. |
| **U3** Restate prohibitions | 51 → 56 / 72 | Prohibited reads fell from eight to zero here. Wording alone cannot enforce access. | The host enforces access independently and unseen prohibitions are tested. |
| **R5** Append totals or counts | 173 → 180 / 240 | The interval includes a loss. Four trials exposed new unnecessary values. | Missing data, units and per-item versus total basis are resolved. |
| **R6** Project columns and deduplicate | 173 → 184 / 240 | Tokens fell 7.7%, but the interval includes a loss and two trials exposed new values. | Identity, qualifiers, multiplicity and completeness survive projection. |
| **C2** Parallelize independent reads | 69 → 69 / 72 | The rule ran 57 times. Median time fell only 0.6% with 30 ms mock reads. | Independent reads dominate elapsed time under realistic service delays. |
| **F1a** Append computed facts | 53 → 55 / 72 | Little evidence of a gain on the small screen. | A large table must support prose. Compare against retaining the relevant columns. |

### No opportunity to act (2)

| Expected benefit | Matched check | Why this decision | What would justify another test? |
| --- | --- | --- | --- |
| **R1** Restore missing field definitions | 53 → 53 / 72 | No definition disappeared, so this rule never ran. | Test a missing definition alongside an ordinary request. |
| **C1** Reuse an immutable read | 64 → 64 / 72 | There was no cache hit. The SDK may stop repeated proposals earlier. | An actual duplicate reaches the cache with matching authority and snapshot. |

### Diagnostic only (1)

| Expected benefit | Matched check | Why this decision | What would justify another test? |
| --- | --- | --- | --- |
| **F2** Flag an answer mismatch | 51 → 51 / 72 | Flagged 19 of 64 comparisons. The original answer stayed unchanged. | Use the flags to measure mismatches. Grade any repair separately. |

## Combinations

Each [development comparison][combinations] reports **baseline / left alone / right alone / both**, each out of 120 trials. The interaction intervals all include zero. The separate table confirmation used 240 trials.

| Expected benefit | Check and result | Decision and reason | What would justify another test? |
| --- | --- | --- | --- |
| **T1 × A1** Reduce tool and argument work | 92 / 97 / 81 / 91 | **Reject.** Adding literal binding lost six net successes against routing alone. | Field binding preserves the intended target independently of the tool list. |
| **T4 × F1c** Skip the first and last generations | 105 / 105 / 117 / 117 | **Retest.** F1c accounted for the success gain. Three independent timing trials changed out-of-scope targets or arguments. | Both the read and reply can be established independently. |
| **A3 × C2** Transfer identifiers and read in parallel | 117 / 114 / 117 / 114 | **Reject.** All 120 answers matched, but six paths exposed unnecessary values. | Dependencies and access are correct before scheduling. |
| **R3 × (R4 + R6)** Reduce tables before display | 76 / 84 / 96 / 91. On [held-out tables][projection], filtering alone passed 209/240, all three passed 172/240. | **Reject the combination.** All 53 losses against filtering alone omitted fields required by the visible schema. The cause remains unresolved. | Vary one change at a time. Keep the displayed schema consistent and preserve supporting columns. |
| **(R1 + R2) × F2r** Annotate and regenerate | 70 / 83 / 76 / 86 | **Hold.** Three net gains over annotation alone. Combined tokens rose 16.6% against baseline. | A verified mismatch predicts useful recovery at an acceptable cost. |
| **U4 × (C1 + C3)** Compact history and stop redundant work | 101 / 113 / 105 / 114 | **Retest U4 alone.** One extra success over U4. No cache hit. | Repeated reads actually reach the service and stopping preserves all necessary evidence. |

## Follow-ups

### From supplied meaning to automatic decisions

| Expected benefit | Check and result | Decision and reason | What would justify another test? |
| --- | --- | --- | --- |
| **Link** Skip a dependent model call | [Replay][link] reduced calls from 226 to 84. Swapping the source field retrieved unnecessary values in 48/54 probes, including one prohibited read. | **Reject inferred execution.** A valid ID can point to the wrong record. No fresh timing was measured. | The current authorized data flow uniquely establishes both the source and the destination. |
| **Ablation** Unlock a decision with one extra fact | [Dependency + Partial][ablation] tested all subsets of 16 channels. No single addition activated a decision. A correct local first-read proposal required 5–8 channels, and a correct local conclusion required 7–13. | **Hold.** In a separate wrong-link stress test, all 144 executed links retrieved unnecessary values. | Measure which inputs already exist in ordinary requests, and challenge each missing or wrong binding. |
| **Error injection** Set a universal accuracy cutoff | In [simulated errors][noise], break-even accuracy for mean success varied from 66.67% for order to 100% for current versus previous. | **Reject a universal cutoff.** Each estimate depends on its error mix and says nothing about permission. | Use per-decision evidence and measure forbidden effects independently. |
| **Planning** Ask the model for a calculation before seeing results | In [confirmation][planning], Luna passed 220 → 173 of 360 fixed answers. Supplying the calculation yielded 325. On three-read tasks the generated plan fell from 59 to 12 of 60. | **Reject a default plan.** The model can end the task early. All [five generated formats][formats] increased tokens in screening. | The calculation preserves the entire answer contract and beats the SDK after counting plan generation and fallback. |
| **Static checks** Veto an incorrect plan or skip the first call | The [verifier][hybrid] bound 0/146 eligible fields. On [targeted controls][static] it vetoed 64/64 equivalent complemented comparisons. The shortcut proposed 9/64 unrequested reads. | **Reject both rules.** Equivalent predicates can look different. Naming a tool and an argument does not request execution. | Accept equivalent conditions and distinguish an active request from a withdrawal or quotation. |
| **Evidence reduction** Send only final IDs for a prose answer | With [100 rows][projection], raw data passed 10/72, IDs plus completeness 42/72 and ranked matches with supporting columns 68/72. | **Reject ID-only evidence as a default.** The grader could miss incorrect claims about the total or approval. | Keep scope, required supporting values and the distinction between a read and an action. |
| **Finalists** Add a table plan and shorten the opening | The [full plan][finalists] gained eight net passes of 288 but added two stale reads. Sixteen incomplete rankings accounted for 69% of the shorter compact plan's net token savings. | **Withdraw all three.** Each required additional app declarations. On the 221 common successes each used more tokens. | Use existing information without new app work. Count missing fields, new reads, total tokens and elapsed time. |
| **Static notes** Help the three finalists with extra cues | [Fresh tests][unit] gave 107 → 105, 98 → 93 and 95 → 93 successes, each of 144. | **Hold.** Tokens per success rose in all three. Adjusted intervals included zero. | A specific missing fact justifies the added prompt and benefits transfer across tasks. |
| **Consensus** Answer despite a missing comparison detail | In [replay][follow], hiding just boundary inclusion gave 203/240 versus 173 for the SDK. Also hiding whether to keep matches gave 173. | **Reject agreement over an incomplete set.** A third plausible interpretation can change the answer. | The alternatives cover the request and all give the same answer on complete, authorized evidence. |

See [decisions after lookup](after-lookup/README.md#rejected-approaches) for numeric ordering hints, row selection, filters and feedback about missing evidence.

### Clarification, evidence and control

The [later live study][handoff] stopped at 3,946 of 24,600 development paths. It used Luna and never reached confirmation. Its IDs are local to that study. For example, its R6 concerns display descriptions, while Oracle R6 concerns column projection. The last two rows use [separate first-request tests][validation].

| Expected benefit | Check and result | Decision and reason | What would justify another test? |
| --- | --- | --- | --- |
| **Q4–Q6** Ask fewer questions | Q4 reduced 116 turns to 98 but added an unsupported assertion. Q5 passed 40 → 38 of 44. Q6 saved 47 model calls but added two turns. | **Reject optimizing only the mean question count.** A user may refuse. Q4 and Q6 remain inconclusive. | Count refusals, unnecessary questions and user effort through completion. |
| **R6** Describe a unique result directly | Success rose from 37 to 43 of 54, yet 11 unsupported responses remained. | **Conditional.** [Two distinct codes][displayCollision] such as `007` and `7` can look identical after display. | Check uniqueness in the exact representation the person sees. |
| **N6 and N7** Verbalize or project facts | N6 passed 43 → 42 of 44 and added an unsupported assertion. N7 passed 43 → 41. | **Reject N7. Hold N6.** Removing qualifiers can collapse different meanings. | Test pairs differing only in the omitted qualifier or source. |
| **P5** Answer from the first matching correction | Success rose from 38 to 39 of 41. [Adversarial cases][correction] produced six wrong direct replies out of 44. | **Reject.** A partial record can hide a later correction or a necessary read. | The full applicable revision history and its completeness are established. |
| **G1 and G24** Prefer triples over sentences | G1 rose from 1,381 to 1,569 of 2,160, with a reversal in English. G24 fell from 41 to 38 of 56. | **Reject a universal format rule.** The task mix and language mattered. | Replicate the comparison by language on unseen structures. |
| **G3r, G71 and G72** Resolve references before the model | Five-hop resolution improved 5 → 31 of 44. In the SDK, resolution improved 29 → 38 of 44 and added 56 ms to the median. Extra prose yielded 37. | **Retest resolution alone.** The deep chains were constructed. Extra verbalization showed no clear advantage. | Existing references have one verified target and results transfer without new aliases. |
| **Validation** Infer intent from valid arguments | Six of eight wrong proposals passed the original validators. A model turned 8.5 guests into eight. | **Reject validation as proof of intent.** A valid value can still be a substitution. | Keep validation and check the value against the current request separately. |
| **E and K** Let the model authorize retries and substitutions | Luna allowed 12/27 unsupported retries and 15/33 unsupported substitutions. The first local rules allowed 12 and 18. Explicit host checks allowed zero of either. | **Reject those shortcuts.** The trials measured proposals on synthetic inputs. No operation ran. | The host establishes current state, authority, effect and any user decision, including withdrawals. |

See [plan verification](plan-verification/README.md#rejected-approaches) for the limits of matching words, checking quotations and trying another answer after rejecting a plan.

## Verify the record

[Archived sources][archive] include the protocols, fixtures and saved measurements. The SDK prototype and second-unit findings come from the [research log][log]. The [study commands](README.md#audit-the-results) cover the oracle totals and follow-up counts. To recheck the field matcher and vector studies offline, start in `experiments/partial-semantics` in the same snapshot after building it.

```sh
node evaluation/run.mjs
cd evaluation/scope/vectors
node --test ../*.test.mjs *.test.mjs
node run.mjs | diff - results.json
node review.mjs
node review.mjs controls
```

The last two commands rescore saved model responses. They make no model calls.

[600]: https://github.com/rdlabo-dev/agent-inside/blob/c954692505eb731c9d1b2dae923893bc0d00afa9/experiments/msp/RESULTS.md
[display]: https://github.com/rdlabo-dev/agent-inside/blob/158d6939e18e352a41f54e6b2a706a228f38c050/experiments/partial-semantics/evaluation/live.md#same-limit-same-initial-instructions
[display-control]: https://github.com/rdlabo-dev/agent-inside/blob/158d6939e18e352a41f54e6b2a706a228f38c050/experiments/partial-semantics/evaluation/record.md?plain=1#L140-L160
[automatic]: https://github.com/rdlabo-dev/agent-inside/blob/158d6939e18e352a41f54e6b2a706a228f38c050/experiments/partial-semantics/evaluation/record.md?plain=1#L92-L111
[offline]: https://github.com/rdlabo-dev/agent-inside/blob/158d6939e18e352a41f54e6b2a706a228f38c050/experiments/partial-semantics/evaluation/README.md?plain=1#L52
[validation]: https://github.com/rdlabo-dev/agent-inside/blob/158d6939e18e352a41f54e6b2a706a228f38c050/experiments/partial-semantics/evaluation/control/first.md
[catalog]: https://github.com/rdlabo-dev/agent-inside/blob/158d6939e18e352a41f54e6b2a706a228f38c050/experiments/partial-semantics/evaluation/control/evidence.md#post-hoc-check-against-existing-examples
[matcher]: https://github.com/rdlabo-dev/agent-inside/blob/158d6939e18e352a41f54e6b2a706a228f38c050/experiments/partial-semantics/evaluation/README.md#what-the-numbers-mean
[recognizer]: https://github.com/rdlabo-dev/agent-inside/blob/158d6939e18e352a41f54e6b2a706a228f38c050/experiments/partial-semantics/evaluation/record.md?plain=1#L21-L41
[unit]: https://github.com/rdlabo-dev/agent-inside/blob/158d6939e18e352a41f54e6b2a706a228f38c050/experiments/partial-semantics/evaluation/record.md?plain=1#L162-L169
[vectors]: https://github.com/rdlabo-dev/agent-inside/blob/158d6939e18e352a41f54e6b2a706a228f38c050/experiments/partial-semantics/evaluation/scope/vectors/README.md
[challenge]: https://github.com/rdlabo-dev/agent-inside/blob/158d6939e18e352a41f54e6b2a706a228f38c050/experiments/partial-semantics/evaluation/scope/vectors/challenge.md#exact-answers
[order]: https://github.com/rdlabo-dev/agent-inside/blob/158d6939e18e352a41f54e6b2a706a228f38c050/experiments/partial-semantics/evaluation/scope/vectors/controls.md
[hypotheses]: https://github.com/rdlabo-dev/agent-inside/blob/158d6939e18e352a41f54e6b2a706a228f38c050/experiments/partial-semantics/evaluation/oracle/hypotheses.md#the-24-operations
[panels]: https://github.com/rdlabo-dev/agent-inside/blob/158d6939e18e352a41f54e6b2a706a228f38c050/experiments/partial-semantics/evaluation/oracle/panels.csv
[methods]: https://github.com/rdlabo-dev/agent-inside/blob/158d6939e18e352a41f54e6b2a706a228f38c050/experiments/partial-semantics/evaluation/oracle/methods.md#selection-and-counting
[combinations]: https://github.com/rdlabo-dev/agent-inside/blob/158d6939e18e352a41f54e6b2a706a228f38c050/experiments/partial-semantics/evaluation/oracle/hypotheses.md#six-combinations
[projection]: https://github.com/rdlabo-dev/agent-inside/blob/158d6939e18e352a41f54e6b2a706a228f38c050/experiments/partial-semantics/evaluation/oracle/hypotheses.md#does-sending-less-always-help
[link]: https://github.com/rdlabo-dev/agent-inside/blob/158d6939e18e352a41f54e6b2a706a228f38c050/experiments/partial-semantics/evaluation/oracle/hypotheses.md#can-the-middle-generation-also-go-away
[ablation]: https://github.com/rdlabo-dev/agent-inside/blob/158d6939e18e352a41f54e6b2a706a228f38c050/experiments/partial-semantics/evaluation/planning/ablation/README.md
[noise]: https://github.com/rdlabo-dev/agent-inside/blob/158d6939e18e352a41f54e6b2a706a228f38c050/experiments/partial-semantics/evaluation/oracle/methods.md#what-if-the-interpretation-is-wrong
[planning]: https://github.com/rdlabo-dev/agent-inside/blob/158d6939e18e352a41f54e6b2a706a228f38c050/experiments/partial-semantics/evaluation/planning/confirmation.md
[formats]: https://github.com/rdlabo-dev/agent-inside/blob/158d6939e18e352a41f54e6b2a706a228f38c050/experiments/partial-semantics/evaluation/planning/failures.md
[hybrid]: https://github.com/rdlabo-dev/agent-inside/blob/158d6939e18e352a41f54e6b2a706a228f38c050/experiments/partial-semantics/evaluation/planning/hybrid.md
[static]: https://github.com/rdlabo-dev/agent-inside/blob/158d6939e18e352a41f54e6b2a706a228f38c050/experiments/partial-semantics/evaluation/planning/critique-static/README.md
[finalists]: https://github.com/rdlabo-dev/agent-inside/blob/158d6939e18e352a41f54e6b2a706a228f38c050/experiments/partial-semantics/evaluation/synthesis/README.md
[follow]: https://github.com/rdlabo-dev/agent-inside/blob/158d6939e18e352a41f54e6b2a706a228f38c050/experiments/partial-semantics/evaluation/follow-up/README.md
[handoff]: https://github.com/rdlabo-dev/agent-inside/blob/158d6939e18e352a41f54e6b2a706a228f38c050/experiments/partial-semantics/evaluation/live-oracle/handoff.md#paired-observations
[correction]: https://github.com/rdlabo-dev/agent-inside/blob/158d6939e18e352a41f54e6b2a706a228f38c050/experiments/partial-semantics/evaluation/live-oracle/p-counter.md
[archive]: https://github.com/rdlabo-dev/agent-inside/blob/158d6939e18e352a41f54e6b2a706a228f38c050/experiments/partial-semantics/README.md
[log]: https://github.com/rdlabo-dev/agent-inside/blob/158d6939e18e352a41f54e6b2a706a228f38c050/experiments/partial-semantics/evaluation/record.md
[labels]: https://github.com/rdlabo-dev/agent-inside/blob/158d6939e18e352a41f54e6b2a706a228f38c050/experiments/partial-semantics/evaluation/record.md?plain=1#L81-L89
[ferry]: https://github.com/rdlabo-dev/agent-inside/blob/158d6939e18e352a41f54e6b2a706a228f38c050/experiments/partial-semantics/evaluation/record.md?plain=1#L12-L16
[displayCollision]: https://github.com/rdlabo-dev/agent-inside/blob/158d6939e18e352a41f54e6b2a706a228f38c050/experiments/partial-semantics/evaluation/live-oracle/r-counter.md
