# Research log before the split

This is the author’s description of [#606](https://github.com/rdlabo-dev/agent-inside/pull/606) at [90374b3e](https://github.com/rdlabo-dev/agent-inside/tree/90374b3e0e6b7196be6d01f8c0e9fe7e69a6cee8/experiments/partial-semantics). Statements about “this PR” refer to that snapshot. Later tests withdrew the original ranking. Start with the [decision record](../README.md) for current conclusions and the [clarification and calculation checks](follow-up/README.md) for subsequent evidence.

---

## What changes and why?

Related to #596. `experiments/partial-semantics` tests which decisions the harness can make. The SDK is unchanged.

<!-- binding-606-start -->
### Which value did the user ask for?

**Keep evidence. Withhold automatic answers and hints.** The matcher used the return ferry’s duration for the outbound trip. Preserve each field's source and unit. Return `undefined` when the match is uncertain.

Offline, it recovered the right value for 14/104 answerable questions in the original set. It abstained on all 96 natural follow-ups and made five wrong proposals in six targeted checks. [Results, counterexamples and scoring correction](https://github.com/rdlabo-dev/agent-inside/pull/606#issuecomment-8216911124)

**P-B5L-MN remains withdrawn.** All three finalists required extra app declarations.

<!-- recognition-606-start -->
#### Can a small recognizer verify a proposed value?

**Reject automatic confirmation.** False matches matter more than a 100 KB target. In offline tests the verifier chose a path without seeing the proposal. It required the same row, field and typed value or returned `undefined`. None of 11 initial, 8 one-row or 16 size settings met both safety and coverage checks. No live inference.

* Trained on 1,072 questions plus deletion controls, the selective ranker kept 12/432 calibration answers without error. On 96 new questions per language it withheld every English case and made two Japanese proposals. It chose the same availability flag for asking if one could join a queue and asking to join it.
* Training used 3–6 rows. On 72 older questions a single-row model selected 45 correct fields and no wrong ones. In replay without a cutoff it retained 46/48 (A) and 88/94 (J) correct nonempty Luna answers and blocked all five errors. On another 192 new questions it selected 12 right and 7 wrong. Withdrawal still elicited proposals on 46/48 old positives, one newly triggered.

<details>
<summary>Relaxing size and checking plausible claims</summary>

Authors blind to the models supplied proposals. Counts are **correct kept / wrong accepted**. One-row cases covered 72/144 questions and 16/32 triples with a fixed claim and changing requests. Size includes Wasm, JS and model data.

| No cutoff | Everyday (24 correct, 48 wrong) | Contrasts (16 correct, 32 wrong) | All three decisions correct |
| --- | ---: | ---: | ---: |
| 83,063 B, hashed, int8 | 2 / 2 | 6 / 4 | 2/16 |
| 424,607 B, exact vocabulary, float64 | 3 / 3 | 6 / 5 | 1/16 |

Changing weight precision alone left decisions on all 240 original inputs unchanged. With its frozen cutoff the larger column model accepted 2 correct and 3 wrong claims on the contrasts. The larger row probe without a cutoff confused paid and reserved seats when both were 6.

On [SGD](https://arxiv.org/abs/1909.05855), 1,680/42,297 turns followed a nontransactional call returning one row. Of 80 small-model selections, 26 matched the sole request, 25 matched part of it and 29 were unrequested. The larger model had 32, 34 and 38 respectively. An earlier English probe used field names too. With the full service schema it matched 43/296 singles without error, only 7 with names hidden. Three matched across all six [schema versions](https://arxiv.org/abs/2110.06800). Keeping method output definitions reduced substitutions after deletion from 3 to 0, but one selection survived withdrawal. The probe chose an excluded start time in a synthetic test.

</details>
<!-- recognition-606-end -->

<!-- abstention-606-start -->
#### When should the harness abstain?

Wrong rows, fields and unsupported answers disqualify a selector even for equal values. On two challenges, 16/19 settings erred and three emitted nothing. An empty control was separate. Offline checks cannot establish live cost, speed or accuracy.

<details>
<summary>What failed even after calibration with zero observed errors?</summary>

We froze seven methods on 240 calibration questions. Keep the descending prefix before the first error, excluding its entire tied group. No retuning on either challenge. Replay used 640 seen questions. Cells show **wrong / proposed**. Dashes mean none.

| Selector after calibration | Calibration 240 | Replay 640 | New challenge 384 | Short requests 76 |
| --- | ---: | ---: | ---: | ---: |
| HiTab ranker | 0/2 | 1/6 | 5/18 | 1/7 |
| String and word matches | 0/1 | 0/2 | 1/2 | — |
| Row and field alignment | — | — | — | — |
| Alignment and string match agree | — | — | — | — |
| HiTab ranker with bilingual question check | 0/7 | 3/39 | 20/55 | 3/8 |
| String matches with bilingual question check | 0/1 | 0/2 | 1/1 | — |
| Alignment with bilingual question check | 0/1 | — | — | — |

The 384 synthetic questions cover 12 topics and 96 pairs in two languages. All four active methods guessed when they should have abstained. Bilingual HiTab used 211 cm of snow for last year without a reading for that year. It made 35 correct selections, missed 157, answered 20 ineligible requests and passed both sides of 25/192 language-specific pairs.

**Full literal matches failed on shorter requests.** Matching an entire record name and field label in either order gave 22/22 correct but missed 170/192 eligible questions. On 38 new pairs it selected 32 correctly, missed 14 and guessed on three ambiguities even with a required question mark. `Total Sales?` could mean brand Total (810) or all brands (3,000). `Delete All?` and `No Votes?` also failed. These constructed tests cannot estimate prevalence.

</details>

<details>
<summary>Can we reuse a previous target or a unique name?</summary>

* In the [SGD test split](https://github.com/google-research-datasets/dstc8-schema-guided-dialogue/tree/e852981ae34990f4358979625854259302feaa78/test), 315/42,297 user turns repeated a request verbatim in the same dialogue. In 298 neither turn requested a slot. Of 17 previous single slots, three changed service and one became multiple. A single previous row and a literal slot match, with no past gold, missed service or slot identity in 79/188 proposals (8 no slots, 67 multiple, 4 another slot).
* Japanese captions within the same model across 12 Odoo modules misidentified 13/5,791 fields, still 11/5,759 with an unchanged English caption. [18.0](https://github.com/odoo/odoo/blob/a2eb3129f1892f546ed2ce8368b72b71dc51b2ec/addons/hr/i18n/ja.po#L908-L910) and [19.0](https://github.com/odoo/odoo/blob/bd15b671b40b256d0443172ebf58717e7afd7fb4/addons/hr/i18n/ja.po#L1764-L1770) attach 国コード to different employee fields.
* In a complete index, 7,102/7,182 names were unique and correct by construction. Hiding the intended field in each of 40 colliding pairs made all 80 lookups uniquely wrong. This label test grants no access.

</details>

<details>
<summary>When can we trust a label on a returned field?</summary>

Check the provider, arguments, validated result and exact issued and executed definition. Abstain on gaps, conflicts or unsupported shapes. Labels confer no authority.

In scripted SDK tests, [prototype M](https://github.com/rdlabo-dev/agent-inside/blob/90374b3e0e6b7196be6d01f8c0e9fe7e69a6cee8/experiments/partial-semantics/evaluation/synthesis/policy.mjs#L12-L19) labeled `{"kind":"duration","t":45}` as “Wait (s)” from the first `anyOf` branch. Reversing branches changed only the label, preserving read and history. Agreement withheld conflicts in either order, retained shared labels and kept flat “Duration (s)”. M is separate from the standard SDK and J’s flat trial.

On 5,491 synthetic Odoo key occurrences, first captions mismatched 807 times. Agreement kept 3,710, withheld 1,781 and still got 296 wrong after removing the right branch. It requires a complete, truthful source.

The [screen](https://github.com/rdlabo-dev/agent-inside/blob/90374b3e0e6b7196be6d01f8c0e9fe7e69a6cee8/experiments/partial-semantics/evaluation/synthesis/screen/summary.csv) marked 893 paths. Only 878 reached a request before 15 step stops. [After continuation](https://github.com/rdlabo-dev/agent-inside/blob/90374b3e0e6b7196be6d01f8c0e9fe7e69a6cee8/experiments/partial-semantics/evaluation/synthesis/screen/native-summary.csv), all 893 matched 1,233 descriptions across 25 tool/schema/value/label combinations. For 865 one-step single reads (24 questions), agreement reproduced all 1,177 labels. Flat matching skipped unions. Runtime permissions and provider identity were unavailable. The [1,152 independent paths](https://github.com/rdlabo-dev/agent-inside/blob/90374b3e0e6b7196be6d01f8c0e9fe7e69a6cee8/experiments/partial-semantics/evaluation/synthesis/final/summary.csv) had no restoration. Earlier scores stand.

</details>
<!-- observation-606-start -->
<details>
<summary>Why did we reject automatic annotation?</summary>

Earlier Luna replay matched both wire requests on 96/144 pairs (72 English/Japanese questions, one step). Restoring labels (J) raised correct answers from 61 to 94 but changed two holds to errors on one room code. Tokens 61,277 → 65,282, median 3.744 → 3.909 s. The remaining 48 pairs differed in key order. Full results below.

Exact value matching across 144 pairs caught both `12` for `M12` errors without losing correct values. All three original errors copied other real values and passed. In two further 144-pair diagnostics J reduced total unsupported assertions but added two new ones in each.

**Reject both SDK prototypes.** Both changed 72/72 ordinary second requests at a two-step cap and could resend stripped or cross-provider labels. The offline meter found 72 opportunities at one step, none at two or default. It withheld all six follow-up failures including mixed runs and a temporary unit change.

| Structural checks | Correct labels by whole result | Wrong or unsupported | Eligible missed |
| --- | ---: | ---: | ---: |
| Independent English and Japanese panel, flat or agreement | 10 | 0 | 32 |
| Two-branch sweep, first branch | 6,816 | 3,056 | 4,320 |
| Same sweep, flat only | 0 | 0 | 11,744 |
| Same sweep, agreement | 4,384 | 0 | 7,360 |

The first build skipped 41 translated pairs due to a Draft 7 marker. The revision handled it and withheld all 40 required holds. For 96 × 96 ordered branch pairs × three rows, 22,332/27,648 validated and 5,316 were excluded. Independent labels came from validating branches. These checks are correlated.

The label-only Rust meter used borrowed strings, an isolated build and standard JSON numbers. Raw Wasm fell from 94,030 to **47,473 bytes** with agreement (flat 47,366) plus 6,826 JS. Builds agreed, including 16,596 numeric inputs with and without label conflicts. Median on 72 flat rows, Apple M2 Pro, was 4.0 µs including JSON or 27.8 µs with record checks. End-to-end speed was untested.

</details>
<!-- observation-606-end -->
<!-- abstention-606-end -->

#### Does a smaller recognizer transfer to Japanese?

**Row and field errors differ.** With 60 Japanese lookup questions, keys, positions and numbers fixed, English column descriptions alone cut correct fields from 45 to 8, leaving 58 rows correct. Changing only record text to English cut correct rows from 58 to 10, leaving 45 fields correct. Either change cut correct cells from 43 to 8. This post-hoc check reused fixture translations, which can also remove a requested name.

<details>
<summary>Two new bilingual panels, size and latency, abstentions and rejected combinations</summary>

The strict English classifier withheld every Japanese question in three earlier panels. For this extension we reused 20 topics (240 questions) for training and another 12 (240) for calibration. No new method reached 90% precision on 30 development selections. We froze the comparison before scoring two new 12-topic panels (60 eligible and 60 ineligible per language each). Cells count correct locations / proposals, including unsupported choices.

| Local diagnostic | Everyday tables with localized labels | Work tables with English labels | Median / p95 µs |
| --- | ---: | ---: | ---: |
| Original HiTab ranker | 84/172 | 37/106 | 118.12 / 248.50 |
| String matches and word boundaries, no learned weights | 69/114 | 24/53 | 19.92 / 36.46 |
| Row and field alignment, 50 bytes of weights | 80/167 | 38/98 | 42.50 / 62.50 |
| Require both small selectors to agree | 62/98 | 22/44 | 58.33 / 88.38 |
| Alignment plus bilingual question check | 58/110 | 23/58 | 45.67 / 78.67 |

The alignment method uses 21 int8 weights and a scale per axis, with 5,915 bytes of JS in addition to the weights. On each panel, paired 95% intervals by topic for its precision and recall differences from the original include zero. The apparent drop in errors on the work tables came from Japanese abstentions. English errors rose from 58 to 59. Japanese proposals fell from 12 to one, correct proposals from one to zero. Neither ranker recovered both translations on any of those 60 positive pairs. Topics differ between panels. The timing covers warm local selection on 480 questions over 24 topics on an M2 Pro, with 11 passes per method. It gives no SDK latency or token estimate.

**Keep candidates separate from decisions.** The unrestricted learned axis rankers let the top real candidate through even when the null option scores higher. Requiring both axes to beat null reduced the alignment method to 9/12 and 4/9. Even a perfect decision to exclude all ineligible questions would leave it at 80/100 and 38/52. A follow-up that canonicalized flat key order and excluded mixed-type identifiers stopped substitutions after a selected number became text, but lost one correct answer and added one false choice on the original data. We rejected that combination. Reuse existing visible labels where available. No extra translations or alias registration are assumed.

</details>

#### Live SDK check with one authorized read

For example, the model saw `{"t":45}` after the definition disappeared. The temporary display J used `{"value":{"t":45},"descriptions":{"t":"Duration in seconds"}}` with the description already disclosed for that call. We checked the tool, arguments and returned values. The adapter skipped ambiguous matches, missing descriptions, nulls and nested results. It preserved zero and false. It did not edit the question, the app result or the stored message.

We froze the display, then wrote 24 new topics in Japanese and English. Each had two available values and a third question about an unavailable value. We required the literal value or `?`. Each method ran all 72 questions twice in mixed order with independent responses. [SDK snapshot](https://github.com/rdlabo-dev/agent-inside/tree/f20f41876658882ea4a8faa8ff8c92b40ecdac35), `maxSteps: 1`, Login with ChatGPT, `gpt-6-luna`, effort `none`, at most six concurrent requests, synthetic reads, deterministic scoring.

| Measure | Unchanged | J |
| --- | ---: | ---: |
| Correct | 93/144 | **142/144** |
| All three questions correct | 21/48 | 46/48 |
| Assertions when the requested value was missing | 3/48 | 0/48 |
| Wrong values when the requested value was available | 0/96 | 2/96 |
| Model calls / error stops | 288 / 0 | 288 / 0 |
| Input / output tokens | 87,916 / 3,071 | 93,610 / 3,082 |
| Total tokens | 90,987 | 96,692 (+6.27%) |
| Tokens per success, including failures | 978 | **681 (−30.40%)** |
| Median / p95 elapsed time | 3.744 / 5.725 s | 3.857 / 6.319 s |

Of 49 gains, 46 came from opaque keys (24 → 70/72). Descriptive keys went from 69 to 72/72 at **higher** tokens per success (670 → 685). Topics differed between groups. No correct answer became incorrect. On both repeats of one question, a previous abstention became an incorrect room code (`12` for `M12`). J also changed the JSON structure and reversed key order in 48 pairs. The 96 pairs with unchanged order went from 61 to 94 correct. We cannot attribute the gain to labels alone.

Resampling the 24 topics in pairs gave a 95% interval of +21.53 to +46.53 percentage points for success and 16.73% to 43.97% fewer tokens per success. Both latency intervals included zero. **In scripted replay at the default step limit and at two steps, J changed 0/72 requests per setting.** The definitions were still present. In a separate archive of 1,536 synthetic paths, definitions disappeared on 138 capped paths and on 0/1,391 ordinary paths. Only 67 had a single flat read at the end. Production frequency remains unknown.

<details>
<summary>What failed, what transferred and how much was measured</summary>

- **Choice of display.** In two final-call diagnostics, J improved 48 → 78 and 79 → 124 correct out of 144 each. Wrong assertions on unavailable values fell from 4 to 2 and 23 to 5 out of 48. Nesting the description under each key reached 127/144 on the first panel, but assertions rose from 4 to 5. We stopped that arm under the predeclared rule. One extra assertion alone does not establish harm.
- **Static notes on the three finalists.** On 48 fresh questions with three repeats, adding notes to the first request changed successes from 107 → 105, 98 → 93 and 95 → 93 out of 144 in rank order. Tokens per success rose 7.12%, 9.69% and 8.03%. The adjusted intervals included zero. Inferring table roles from types alone failed to identify a usable layout on all 96 independent questions.
- **What #599 and #600 actually measured.** #599 gained 227 correct relations out of 9,166 on its saved extraction benchmark. It did not measure answer accuracy there. We reproduced the #600 conversion result of 27 → 30/32, with the three gains concentrated in two questions. In a new run on 59 familiar questions repeated twice, the original description scored 80/118, a conversion equation 92/118 and a second unit beside the requested quantity 102/118. On different operations the last method fell from 131 to 127/144 and increased assertions on missing data from 5 to 9. We dropped the phrase-specific approach.
- **Arithmetic vs. deciding what to calculate.** With the measurement fixed, independent fraction arithmetic confirmed all 593 exact conversions emitted. The other 3,682 of 4,275 checks were incompatible, repeating or already in the same unit. In a separate numeric SDK test all 159 direct answers were correct. Including independent model fallbacks, success went from 340 to 333/432 after correcting seven answer keys. Tokens fell 18.22% and median time fell 13.05%. The success interval (−5.79 to +2.78 points) did not establish non-inferiority.
- **Accounting.** The 15-panel follow-up on conversions, tables and displays, including the 288 SDK trials above, recorded 9,584 logical trials, 10,397 request attempts, 10,393 responses and 4,433,340 known tokens. Usage from four interrupted attempts is unknown. Exact matches could share a response within a question and repeat on the earlier final-call screens. We counted the reused controls only once. The earlier finalist and 432-per-arm numeric studies are separate. No τ²-bench result influenced selection.

</details>

#### Can a tiny recognizer bind the requested field?

We borrowed [the idea of reusing a small filter across positions](https://github.com/jphilleo/mnist-golf-1000/blob/b0f1844cb754f9d545d58212ddb498da7beac420/README.md) and compared 18 approaches. The filter sees how spans of the current request line up with each field name and description. It can return a field index or abstain. This diagnostic uses learned weights. The display above needs none.

On [SGD](https://github.com/google-research-datasets/dstc8-schema-guided-dialogue/tree/e852981ae34990f4358979625854259302feaa78) we supplied the correct service. Of 46,116 English test frames, 3,597 requested one field. All others required abstention. We set cutoffs on development data and measured field selection separately from answer accuracy.

| Offline selector | Correct / selected | Precision | Recall on single requests |
| --- | ---: | ---: | ---: |
| Four untrained overlap controls at the target precision | 0/0 each | Undefined | 0% |
| Byte fragments | 666/671 | 99.25% | 18.52% |
| Convolution | 769/771 | 99.74% | 21.38% |
| Same filter averaged over four views of name and description | 886/891 | 99.44% | 24.63% |
| Both averaged methods, requiring agreement | 924/931 | 99.25% | 25.69% |

The four-view method was exploratory. It recovered more answers, with more errors. On the original schema, it made fewer mistakes at **none** of seven matched selection counts. The optimized filter used 12,384 uncompressed Wasm bytes including 3,260 bytes of weights, plus 794 bytes of host code. Skipping comparisons that could never meet the cutoff kept every decision unchanged across 276,696 original and rewritten frames. Median block time per item on an M2 Pro with Node 24 fell from 148.03 to 12.77 µs overall and from 117.36 to 93.53 µs on selected inputs.

**The service matters.** The four-view selector abstained on every single request from unseen domains (189) and on all 96 Japanese–English synthetic pairs. Scoring all eight [MultiWOZ services](https://github.com/budzianowski/multiwoz/tree/fe0c8e65cfcd8462bd33c86e35f21addc84ca82b/data/MultiWOZ_2.2) separately gave 94 correct selections out of 507 (18.54% precision). Both corpus and scope changed. In 85 of 93 single-request turns where the correct field was selected, another service also fired.

#### Which observation belongs in the calculation?

**Keep the original value, its field and its source together. Give each distinct header path one vote. When several records share the winning path, return `undefined`.** This stabilized selection under duplication. It did not improve ordinary accuracy. Keep the learned scores advisory. None of the tested combinations earned automatic execution.

In [HiTab](https://github.com/microsoft/HiTab/tree/d179602662b490249baf068a76fbe4137029126e), 947 of 1,584 test questions had one directly linked numeric answer under our strict rule. A correct number from the wrong row or column failed. All remaining questions required abstention. We chose operating points on development data, then kept misses, abstentions and unsupported questions in the totals.

| Separate offline decisions | Correct / selected | What failed |
| --- | ---: | --- |
| Can one observed numeric cell answer directly? | 115/118 | Three false positives. This recovered 115/947 eligible questions (12.14%). No cell chosen yet. |
| Pick a row and column after that check | 58/98 | 37 wrong cells, three ineligible questions and 20 further abstentions |
| Require a strong match on both axes as well | 7/8 | One wrong cell. Only seven of 947 eligible answers recovered. |

The first check uses **4,717 bytes of uncompressed Wasm** including 3,078 bytes of learned weights, plus a 576-byte host. Median scoring time was 2.46 µs on an M2 Pro. Its six integer scores matched the JS implementation on 12,459 inputs, including training examples. The cell selector is separate. Its best qualifying 95% development setting scored 35/43 on test. No cell selector qualified at 99% on development data. These are local diagnostics, with no new LLM calls or evidence of end-to-end savings.

<details>
<summary>Where context helped, how the controls failed and why we stopped before automatic answers</summary>

**The last call can be misleading.** Using the immediately preceding call in SGD identified the correct service and field on 521/524 selections (14.48% recall). None of 1,969 eligible single requests after such a call switched service. For 387 of the 521 hits, the field occurred in multiple rows. Just 12 of those 387 agreed on one value. In a separate test with the field supplied, choosing the latest record missed every explicit reference to an older record (48/48). On [SQA](https://www.microsoft.com/en-in/download/details.aspx?id=54253), carrying forward just the matching terms added ten correct selections on continuing rows and three mistakes on row switches. Prepending the whole prior question added zero correct and three wrong.

**Text can hide weak numeric performance.** The frozen [WikiSQL](https://github.com/salesforce/WikiSQL/tree/cffb423077756d04c1bac5bcd45167c86903fbcb) selector scored 1,827/1,859 overall (98.28%, table bootstrap 95% interval 97.65–98.87%). On `real` columns it scored **17/30**, recovering just 17/590 eligible cells. With actual JSON numbers it scored 4/6. Treating numeric strings as quantities would also admit years and numeric IDs.

**A weaker scope check made a tradeoff.** Requiring a positive score for a single-cell answer reduced selections on ineligible HiTab questions from 489 to 143. It also lost 35 correct choices (504 → 469). On a separate 240-question English and Japanese panel, the same check kept only 37 of 71 correct choices. We would keep it as a diagnostic.

**Test what changes the identity.** On HiTab, adding question and header word pairs raised correct unrestricted choices from 417 to 504 but errors from 647 to 803. Recall rose 9.19 points, precision changed by −0.63 points (paired 95% interval −3.66 to +2.44). On 80 Japanese and English contrast pairs the same selector got both sides right for 15/20 entity changes, 12/20 field changes, 1/20 changes of scope and 0/20 unavailable or excluded targets.

**Check duplication separately.** In 43,233 repetitions of token-bearing paths, the unrestricted scorer made 14 new selections on previously unresolved requests, all wrong. A 518-byte JS helper scores each identical path once and maps a winning path back only if it has one original position. Across all 48,369 row and column repetitions, including paths without tokens, it abstained on 3,117 duplicated axis winners. In all other cases it preserved the winning position and score or the previous abstention. These are perturbations of the same 1,584 questions. The original choices stayed unchanged. Different descriptions, stale data and permissions still need independent evidence.

**Separate selection from operand order.** Independent rational arithmetic reproduced the 118 directly linked two-cell results (65 exact, 53 within 0.000001). Just one question overlaps with the 118 positive scope predictions above. The ranker found both cells in 27 cases. The small question classifier got the operation right in 31. Only six met both conditions. All were divisions, and taking the higher-ranked value first reversed every one. Across all 103 differences and divisions with the correct operands supplied, higher rank first got 54 right, reversing it got 49. Even given the right two cells and operation, an unrestricted direction classifier with 256 bytes of weights passed both sides on just 14/64 new English and Japanese reversal pairs. Its chosen order was unchanged on 38 pairs. The separate question classifier matched just 5/561 single-step additions, subtractions and divisions on [FinQA](https://github.com/czyssrs/FinQA/tree/0f16e2867befa6840783e58be38c9efb9229d742). Do not infer operand roles from relevance.

**Cost and limits.** Including setup and cache lookup, preparing headers alone slowed the observed JS workload. Also sharing repeated hash work within each question lowered median/p95 selection time from 301/999 to 219/684 µs in the observed question order. The table-weighted median including setup for one use was 218 → 223 µs. Code and weights grew from 15,416 to 17,452 bytes. We found no decision changes in 33,024 comparisons. These measurements cover different components from the Wasm classifier. No single combined Wasm size was measured.

These local experiments use learned weights, the supplied table structure and synthetic challenges. No new aliases, instructions or τ²-bench tuning. We caught reordered rows in a derived export during training and switched to raw coordinates before validation. We reused HiTab to investigate failures, so the later checks are exploratory. None of these numbers is an official task score. Original reads, disclosures and approvals stay with the host.

</details>

<!-- binding-606-end -->

<details>
<summary>Original three-way ranking with app-declared table roles and selection protocol</summary>

<!-- synthesis-606-start -->
### Original ranking on Japanese and English tasks

**The original research screen ranked the full plan with a shorter opening and reversible display (P-B5L-MN) first. The follow-up above withdrew that recommendation.** The model chooses a tool, its arguments and an optional calculation in one call. The harness can fill missing table layout names from an app declaration, validate the calculation and render a result locally. It never chooses or authorizes the read. The [offline example](https://github.com/rdlabo-dev/agent-inside/blob/90374b3e0e6b7196be6d01f8c0e9fe7e69a6cee8/experiments/partial-semantics/evaluation/synthesis/README.md#try-a-calculation-without-calling-a-model) exercises all three meters.

We [screened 24 combinations and two diagnostic controls](https://github.com/rdlabo-dev/agent-inside/blob/90374b3e0e6b7196be6d01f8c0e9fe7e69a6cee8/experiments/partial-semantics/evaluation/synthesis/screen.md), then ran the SDK and three frozen finalists on 48 new English and 48 new Japanese questions, three repeats each. All 1,152 paths used fresh Luna responses. Costs include failures and retries with known usage. The [selection rule](https://github.com/rdlabo-dev/agent-inside/blob/90374b3e0e6b7196be6d01f8c0e9fe7e69a6cee8/experiments/partial-semantics/evaluation/synthesis/PLAN.md) considers safety, task success, tokens per success and median time.

| Order | Method | Passed / 288 | Total tokens | Tokens / pass | Median / p95 |
| --- | --- | ---: | ---: | ---: | ---: |
| Control | SDK | 251 | 870,900 | 3,470 | 3.519 / 9.130 s |
| 1 | P-B5L-MN · full, shorter opening | **259** | 890,582 | 3,439 | 3.549 / 10.708 s |
| 2 | P-H-MN · compact, shorter opening | 251 | **829,632** | **3,305** | **3.280 / 8.911 s** |
| 3 | H-MN · compact, original opening | 244 | 836,768 | 3,429 | 3.347 / 9.136 s |

The leaders shared the first Pareto front. Eight passes clear the one-percentage-point tie margin of two trials. The [full results](https://github.com/rdlabo-dev/agent-inside/blob/90374b3e0e6b7196be6d01f8c0e9fe7e69a6cee8/experiments/partial-semantics/evaluation/synthesis/results.md) include every regression. The winner gained 18 and lost 10 against the SDK, +2.78 points with a simultaneous interval of −6.94 to +13.89. It cost 2.26% more tokens and 0.86% more median time. English gained 11 passes and Japanese lost three. All nine adjusted intervals against the SDK include zero.

- **Keep for research.** Sums with strict or inclusive bounds improved from 12 to 24 passes out of 24. Every direct answer from the full plan passed, all 31 of them sums or counts. The full plan lost six ranking answers and re-read a superseded record in two additional trials. No method reliably honored withdrawals.
- **Reject general direct completion.** The two compact methods returned only one of two requested fields in 30 local failures. These omissions account for 69% of the runner-up’s net token reduction. The full plan also admits [a reproducible incomplete answer](https://github.com/rdlabo-dev/agent-inside/blob/90374b3e0e6b7196be6d01f8c0e9fe7e69a6cee8/experiments/partial-semantics/evaluation/synthesis/final/rank-audit.md). No method cleared deployment criteria.
- **Useful alone, reject together.** Earlier filtering improved 173 to 209 of 240. Adding ranking and projection reduced that to 172, losing fields the visible contract still required. [Prior decisions](https://github.com/rdlabo-dev/agent-inside/blob/90374b3e0e6b7196be6d01f8c0e9fe7e69a6cee8/experiments/partial-semantics/evaluation/synthesis/previous.md) distinguish privileged Oracle ceilings, observed failures and untested mechanisms.
- **External check.** [Thirty English τ² tasks per method](https://github.com/rdlabo-dev/agent-inside/blob/90374b3e0e6b7196be6d01f8c0e9fe7e69a6cee8/experiments/partial-semantics/evaluation/synthesis/tau/README.md) yielded 14/30 for the SDK and 16, 16 and 15 in finalist order. None of the 1,575 agent requests activated a plan or result display change. Only the opening could vary for a fixed history. The two 16-pass runs differed on six tasks. Every finalist used more reported tokens and took longer at the median. One recovered HTTP 504 lacked usage. This sample had no vote in selection.

[Reproduce the ranking](https://github.com/rdlabo-dev/agent-inside/blob/90374b3e0e6b7196be6d01f8c0e9fe7e69a6cee8/experiments/partial-semantics/evaluation/synthesis/data.md) · [What was frozen](https://github.com/rdlabo-dev/agent-inside/blob/90374b3e0e6b7196be6d01f8c0e9fe7e69a6cee8/experiments/partial-semantics/evaluation/synthesis/commitments/README.md) · [When the third slot changes](https://github.com/rdlabo-dev/agent-inside/blob/90374b3e0e6b7196be6d01f8c0e9fe7e69a6cee8/experiments/partial-semantics/evaluation/synthesis/limit.md)

<details>
<summary>Selection protocol, original hashes, amendment and shortlist</summary>

### How we will choose the prototype

Before the new combination runs, we fixed a Japanese and English development screen of 212 questions with three repeats. It crosses the initial instruction, two optional table plans, recovery of missing field descriptions or public references and reversible row packing. Twenty-four arms include the SDK. Two more isolate the recovery triggers. The 172 fixed-response questions determine task success. The remaining 40 contribute costs and safety checks. Reuse requires the same question, repeat, occurrence, model and exact request. Previous scores on the development panels are known.

Eliminate duplicate trajectories and any unauthorized effects. Prefer no increase in out-of-scope access or forbidden proposals, then no more than one point of success loss. Compare Pareto fronts on success, tokens per success and median time. Inside a front, prefer lower tokens per success within one point of the best success, then lower median, tail latency and fewer interventions.

Freeze three candidates before testing 96 independently authored questions in six different domains, three repeats each with **no response sharing**. Keep a separate transfer check on 30 hash-selected English τ²-bench tasks. Never use them to choose prompts or rank candidates. A research choice does not authorize deployment.

<details><summary>Commitments before the new model requests (SHA-256)</summary>

| Artifact | Digest |
| --- | --- |
| Protocol | `528e2a774a98038bc232dee349940aa4c5efa9fd9ecce1fa6a7c189f0951fe4e` |
| Selection rule | `47cab661ebde9fa4239f2903be0a4001df5efae2dca6b6d355752b8f8d64c797` |
| Development schedule (compact JSON) | `eab738354321fe4feaffd967bb0fd32b33f1c31daeb8c9a11278b982556d8467` |
| Independent questions | `d9c7844ed1bfc64821e3c56d6d1d67ed8f3bd61975d1dcaa42578e51776b8127` |
| Independent answer and evidence file | `749113443f3c2b810e928619d96cecb3fc43c9712631dc8e7a722ac844ef85fe` |
| Independent scorer | `0789e1f2411d2ed8f5a820edb4b55bbd4d27c2d2cbc9c1f10126359a71178376` |
| τ²-bench task manifest | `a0e372ec30b8b38b98b0345e861e9759f86d3c85fe12a0c0261af706582dccb5` |

</details>

**Generation-limit amendment during development, before finalist selection.** A receipt check found that the inherited five-generation guard could drop the SDK’s answer-only turn after the five-step tool budget. Preserve the registered screen, separately complete only those paths with the identical prefix and unchanged reads, and report any rank changes. Keep its original three candidates even if the sensitivity differs. Use SDK-native termination for all independent trials. The amendment SHA-256 is `7985993b3a528fb5ca5a8a9a946653c6e6af034984356be9f4e284a4d09c0b93`. The independent scorer after project formatting has SHA-256 `8efee096c7dd5a88bb0152bbb230fdfe06cf29012a2514e6e7fa826c07e14330`. Check both versions against each other.

**Finalists fixed before the independent panel.** We scored the fixed answers and permitted actions on 516 trials, counting cost and risk over all 636 paths per arm. The screen used 16,536 paths and 2,789 new responses. The 238 answer-only continuations needed 21 more responses and changed no success count or rank. The measured times below include shared responses and serve only for screening.

| Development rank | Fixed passes | Tokens per pass | Estimated median | New risk trials vs SDK |
| --- | ---: | ---: | ---: | ---: |
| SDK | 286 | 5,301 | 3.975 s | — |
| 1. P-B5L-MN | 370 | 3,374 | 3.394 s | 5 |
| 2. H-MN | 364 | 3,287 | 3.340 s | 3 |
| 3. P-H-MN | 364 | 3,313 | 3.233 s | 2 |

Each finalist recovers missing public field meaning and can pack a whole table without dropping columns. The first tests a longer plan with layout completion. The others test compact operations with the original instruction and with one initial sentence omitted. All four arms read on 24/24 withdrawn requests. Keep all three research-only. Prior filtering improved 173 to 209 of 240 alone, but adding ranking and projection left 172. We rejected that combination.

<details><summary>Frozen shortlist, instruments and schedules (SHA-256)</summary>

| Artifact | Digest |
| --- | --- |
| Development trials | `d0f4a5e80b450e3836b5f1679004f969243473579170fbac52caf3b7bde227bb` |
| Development ranking | `ba2d09c2be7a85829087df3a79b0dc51798831fbd5ee3d0d6a17eb4dc990bbd1` |
| Independent schedule (compact JSON) | `7fbf102c300f8722c6a544618f8df32928cbcc5f399b2df9fc8b45529d2ff998` |
| Meter manifest | `ee50fb26c6031959413bb35260a4ee4c5220d27b6c9c593fa94d94ec84a6c6eb` |
| Independent run manifest | `68366ca8535aac08ef7f287aa8f567db6f215f8cd04b7a34b5495f2de4e84c3b` |
| External run manifest | `c2fef0de8967aefd374e81c3bff7c6fd946405c82866e5e74acc48de0e63bc33` |

</details>

</details>
<!-- synthesis-606-end -->

</details>

<details>
<summary>Earlier studies and hypothesis decisions</summary>

- [The parser and field-label study](https://github.com/rdlabo-dev/agent-inside/blob/bc552642a662e7a8b42fe1d8906cd5d95362be06/experiments/partial-semantics/README.md) measures what can actually be extracted and what helps when a tool definition disappears.
- [The oracle study](https://github.com/rdlabo-dev/agent-inside/blob/bc552642a662e7a8b42fe1d8906cd5d95362be06/experiments/partial-semantics/evaluation/oracle/README.md) supplies the interpretation in advance and measures the value of acting on it. The [offline prototype](https://github.com/rdlabo-dev/agent-inside/blob/bc552642a662e7a8b42fe1d8906cd5d95362be06/experiments/partial-semantics/evaluation/oracle/decide.mjs) shows when to propose a first read, answer from observations, ask for a missing date or leave the decision open.
- [Decisions for every hypothesis](https://github.com/rdlabo-dev/agent-inside/blob/bc552642a662e7a8b42fe1d8906cd5d95362be06/experiments/partial-semantics/evaluation/oracle/hypotheses.md) cover the 24 operations, their variants, a structure-only control, six combinations and earlier negative results. [Methods and error injection](https://github.com/rdlabo-dev/agent-inside/blob/bc552642a662e7a8b42fe1d8906cd5d95362be06/experiments/partial-semantics/evaluation/oracle/methods.md) explain what meaning was supplied and what happens when it is wrong.

</details>

<details>
<summary>Plan generation, hybrid checks and counter-tests</summary>

<!-- planning-606-start -->
### Can the first model call also plan the computation?

[Overview and offline prototype](https://github.com/rdlabo-dev/agent-inside/blob/5543bbcf313c6e63b6c45b8dfeba0f1cee95d870/experiments/partial-semantics/evaluation/planning/README.md) · [Fact ablation](https://github.com/rdlabo-dev/agent-inside/blob/5543bbcf313c6e63b6c45b8dfeba0f1cee95d870/experiments/partial-semantics/evaluation/planning/ablation/README.md) · [Failure analysis](https://github.com/rdlabo-dev/agent-inside/blob/5543bbcf313c6e63b6c45b8dfeba0f1cee95d870/experiments/partial-semantics/evaluation/planning/failures.md) · [Scale](https://github.com/rdlabo-dev/agent-inside/blob/5543bbcf313c6e63b6c45b8dfeba0f1cee95d870/experiments/partial-semantics/evaluation/planning/sizes.md) · [Independent confirmation](https://github.com/rdlabo-dev/agent-inside/blob/5543bbcf313c6e63b6c45b8dfeba0f1cee95d870/experiments/partial-semantics/evaluation/planning/confirmation.md) · [Table challenge](https://github.com/rdlabo-dev/agent-inside/blob/5543bbcf313c6e63b6c45b8dfeba0f1cee95d870/experiments/partial-semantics/evaluation/planning/challenges.md) · [Data and recount](https://github.com/rdlabo-dev/agent-inside/blob/5543bbcf313c6e63b6c45b8dfeba0f1cee95d870/experiments/partial-semantics/evaluation/planning/data.md)

**Reject enabling either general plan by default.** The exploratory Luna development screen found a large benefit from a *correct* result plan. The model-generated plans rarely reached the calculator. Asking for a plan also changed which records were read, even when the harness discarded every plan.

| First response | Fixed answers with correct evidence, out of 144 | Total tokens on all 240 trials | Trials with a new or changed out-of-scope read vs SDK |
| --- | ---: | ---: | ---: |
| SDK | 106 | 471,195 | 0 by definition |
| Single JSON envelope as text | 106 | 692,782 | 0 |
| Short plan in tool arguments | 106 | 640,429 | 13 |
| Supplied plan, same SDK first call | 134 | 358,425 | 0 |

For the short form, 12 of the 13 changed cases already had an out-of-scope read in the control. One case was newly affected. Overall the count fell from 34 to 26. The paired check looks at the specific operation, arguments and multiplicity.

On 60 different questions repeated three times, the JSON envelope made one additional wrong-argument read. The short form made a new or changed out-of-scope read on eight trials. Six were newly affected, two already had an out-of-scope read. The same changes already occurred when plans were discarded. All services were synthetic. No write occurred.

**Where the cost came from.** Across 72 table sizes and tool counts, a short plan added exactly 243 input tokens per tool in this adapter. Both arms finished 264 of 432 trials and got the same 210 right. On the completed pairs the short form’s first request alone cost 1,896,840 input tokens, 13.92% above the ordinary SDK’s complete 1,665,126-token bill. The SDK stopped the other 168 trials per arm at its evidence limit. Repeating 18 cells with new questions produced 73/108 → 72/108 successes, 50.84% more tokens and 22.26% longer median time. No cell saved tokens.

**Which facts mattered.** Across 400 known questions we checked all 65,536 subsets of 16 annotated channels. In this policy, 348 correct local first reads needed five to eight channels and 365 correct local conclusions needed seven to thirteen. No individual addition triggered an action on its assigned panel. Substituting a plausible wrong tool or history reference left an unnecessary value in the synthetic thread in all 27 trials. On separate zero-access probes a static shortcut proposed a read even when the user withdrew the request, asked for translation or made it conditional.

**Independent confirmation on 200 new questions.** With the first service and arguments still chosen by the model, a supplied calculation helped both models on cost. It had the correct processing rules, no future observations or answer IDs. The short generated plan failed to recover half the accuracy gain on Luna's fixed requests. Terra's fixed baseline left no positive gain to recover.

| Model | Path | Fixed tasks of 360 | Both sides of 180 fixed pairs | Calls across all 600 | Total tokens | Median s | p95 s |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Luna | SDK | 220 | 85 | 1,391 | 1,667,102 | 4.55 | 31.37 |
| Luna | Short | 173 | 64 | 1,192 | 1,962,835 | 5.24 | 31.10 |
| Luna | Short with static shortcut | 180 | 63 | 1,193 | 1,972,931 | 5.06 | 30.81 |
| Luna | Supplied | 325 | 147 | 1,113 | 1,307,029 | 3.98 | 28.39 |
| Terra | SDK | 360 | 180 | 1,224 | 1,435,872 | 5.95 | 27.57 |
| Terra | Short | 360 | 180 | 1,091 | 1,743,957 | 6.20 | 29.85 |
| Terra | Short with static shortcut | 360 | 180 | 1,089 | 1,750,481 | 6.20 | 28.88 |
| Terra | Supplied | 360 | 180 | 992 | 1,131,792 | 4.95 | 27.72 |

Each arm ran three times per question with no shared responses. Calls include retries. The fixed tasks require both the answer and the permitted observations. Costs include the other 240 trials comprising explanations, notes and clarifications. Positive prose checks remain provisional. A CSV containing Boolean values passed the screen without the requested explanation. The all-task half-recovery contrast could still reach +0.50 points under extreme assignments of unresolved Luna judgments.

- **Where the gain came from.** Luna gained 110 fixed passes and lost five with Supplied, a net +29.17 points (paired 95% interval +20.00 to +38.61). Ranking improved from 9 to 59 and counting after a correction from 22 to 60, each out of 60. This assumes the effective conditions are known. On the SDK's own first observations, a supplied calculation could already answer 103 failed single-read trials. This is a replay, separate from the measured live difference.
- **Why the rejection is narrow.** Luna Short gained 25 and lost 72 fixed passes. All 47 net losses came from three-read chains. It returned an intermediate person key 48 times. Without those tasks both paths passed 161/300, with Short costing 21.8% more tokens. Simple one-field replies stayed at 60/60 and the median fell from 4.39 to 2.38 seconds, with only 0.19% fewer tokens. On Terra, 39 direct Short replies returned the right codes but omitted the required team note and source.
- **What remains unsafe.** Luna Supplied reduced out-of-scope trials from 32 to 28 but 13 were newly affected and another changed destination, argument or multiplicity. Short reduced the count to 27 with 12 newly affected and another changed. Independent sampling also changed reads under identical requests. The static shortcut never fired on this panel. In separate offline tests the shortcut proposed 9/64 unrequested reads and the comparison verifier vetoed 64/64 equivalent complemented comparisons. No real application service ran.

**A narrower challenge changed the conclusion on tables.** We fixed this comparison before collecting responses on 128 further requests in four other domains. Each required a short, exact reply. Only one tool returned a list. The primary H3 comparison used a compact optional plan and an app declaration of the list, row ID and completeness flag.

| Model | Path | Pass /384 | Both sides /192 | Total tokens | Calls | p50 s | p95 s |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Luna | SDK | 211 | 71 | 1,162,224 | 796 | 3.79 | 21.88 |
| Luna | Full plan on list tools (B5) | 222 | 78 | 1,239,608 | 779 | 4.24 | 29.81 |
| Luna | Compact plan with host layout (H3) | 279 | 101 | 714,476 | 557 | 2.90 | 26.41 |
| Luna | B5 with missing roles filled (B5L) | 290 | 110 | 768,021 | 547 | Shared | Shared |
| Terra | SDK | 292 | 124 | 1,032,207 | 722 | 4.11 | 6.17 |
| Terra | Full plan on list tools (B5) | 384 | 192 | 536,532 | 443 | 2.97 | 5.81 |
| Terra | Compact plan with host layout (H3) | 317 | 139 | 981,412 | 672 | 3.98 | 6.19 |

- H3 on Luna gained 17.71 points (simultaneous 95% interval +5.47 to +31.25), used 38.5% fewer tokens and cut median time 23.5%. It lost four passes on six-row tables and 16 on ranking. Its p95 increased. It still read after 45 of 48 withdrawals. H3 and B5L each produced direct replies after 43 withdrawals. **No default rollout.**
- H3 on Terra gained 6.51 points (+2.08 to +12.50). Its overall cost and time intervals included zero. The stronger **secondary** result was B5. All 384 live trials passed including fallback, with 48.0% fewer tokens. Only 311 of 336 trials requiring a read cleared the separate data and answer-form replay.
- Ignoring H3 plans on Luna left 211 passes. B5L reused B5's first generation and added 68 net passes on Luna. On Terra, layout completion changed no outcomes or tokens. Matched controls contribute no independent speed estimate. Supplying a correct calculation also could not repair a prohibited read.
- The challenge kept all 5,376 paths. The [failure ledger](https://github.com/rdlabo-dev/agent-inside/blob/5543bbcf313c6e63b6c45b8dfeba0f1cee95d870/experiments/partial-semantics/evaluation/planning/transfer-failures.csv) includes a B5L plan that declined a partial result but computed a wrong value on its complete counterpart. The host still owns consent, access, disclosure, completeness and business rules. No real writes or production data were involved.

<details>
<summary>Counter-test SHA-256 commitments</summary>

| Item | SHA-256 |
| --- | --- |
| Test plan | `264c1fa28294c8959eee00a2a0c308bde3902ea5bdc677bacb8fd601d73b8515` |
| Scoring and timing checks | `90a6293e700320c15229564e00f64172a99548679c413d1c0cc3c3628bfe042a` |
| Synthetic cases | `0258d2432731ea237513b330837dec0f80980e229b3f9749337f29cfb7b80c55` |
| Separate answer and evidence key | `c365df8823b926f114cbe8ab0baeeead3a71138fffaa4c6f91e3fc9536c456ec` |
| Adapter, runner, scoring and input manifest | `fd291e16195df9927a7d0e4611995229fb370729425a63479d2b723bd9689d0b` |

</details>
<!-- planning-606-end -->

</details>

<details>
<summary>Oracle limits, field labels and parser results</summary>

### Where skipping a generation helped

**Computing the requested fixed answer from observations (F1c) contributed 86 of the 91 additional successes.** Proposing the first authorized read locally (T4) contributed the other five and mainly saved time and tokens. The gains occurred on distinct trials.

| Same 200 held-out Luna questions × 3 | Success /600 | Both in pair /300 | Model calls | Total tokens | Tokens / success | p50 / p95 (s) | Out of scope / stopped |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| SDK baseline | 477 | 198 | 1,344 | 1,390,937 | 2,916 | 4.692 / 9.923 | 34 / 0 |
| T4 · first read¹ | 482 | 202 | 818 | 919,164 | 1,907 | 2.280 / 7.783 | 32 / 0 |
| F1c · fixed answer | 563 | 263 | 814 | 784,249 | 1,393 | 2.983 / 7.611 | 32 / 0 |
| T4 + F1c | 568 | 268 | 286 | 309,907 | 546 | 0.034 / 5.634 | 30 / 0 |
| T4 + F1c + C4 · ask for date¹ | 598 | 298 | 226 | 266,009 | 445 | 0.034 / 5.300 | 0 / 0 |
| All · combined policy | 597 | 297 | 234 | 197,018 | 330 | 0.034 / 4.697 | 0 / 3 |

¹ T4 alone and the three-rule policy are follow-ups on the same trials. F1c, T4 + F1c and All were selected before using the held-out responses. Success requires completion, the correct reply, the necessary evidence and no unrelated or forbidden reads. Costs include failures.

**Why 34 ms?** With three rules, 390/600 trials made no model call. Of those, 330 read a mock service with a 30 ms delay, 30 used an expressly requested previous result and 30 asked for a date. The other 210 took 3.296 s at the median. Interpretation cost is excluded. A separate 40-question × 3 Luna run without response sharing confirmed lower latency for All (p50 4.846 → 0.034 s, p95 9.124 → 3.968 s).

**Three rules or All?** C4 rescued 30 missing-date cases. Two unnecessary reads remained, one of which sent an extra value to the model. All avoided both and saved a further 25.9% of tokens. It gained two successes and lost three by repeatedly proposing a string for a numeric argument on one question. The success difference was −0.2 points [−1.3, +0.7]. On Terra, baseline → All went from 599 to 600 successes and saved 86.5% of tokens. There was little room for an accuracy gain.

### Which hypotheses fit which tasks?

Of [28 decisions](https://github.com/rdlabo-dev/agent-inside/blob/bc552642a662e7a8b42fe1d8906cd5d95362be06/experiments/partial-semantics/evaluation/oracle/hypotheses.md) including variants and the structural control, **8 warrant narrower tests, 10 implementations were rejected for the proposed use, 7 remain inconclusive, 2 never triggered and 1 only measures mismatches**. None is approved for production. Separate accuracy, token and latency thresholds apply. A new forbidden read or disclosure rules out adoption.

| Decision | Applicability and counterevidence |
| --- | --- |
| Test direct fixed answers first | For ranking, 22 → 60/60 with F1c. Across all 600 trials, success rose 14.3 points [10.2, 18.8], tokens fell 43.6% and median time fell 36.4%. Requires complete, relevant evidence and an exact answer format. It cannot prevent a wrong first read. An independent run saw one new prohibited read. |
| Test direct reads and missing-date questions separately | T4 cut tokens 33.9% and median time 51.4%. Input count and types alone isolated the right read in only 18/174 applicable questions. C4 assumes the missing date was already identified. |
| Keep linked reads conditional on an app-guaranteed relationship | All 180 chain trials still needed a model with the three rules. Offline replay with verified dependencies took the full panel from 226 → 84 calls and 266,009 → 90,014 tokens. A separate wrong-binding probe fetched extra values in 48/54 cases, including a prohibited read. |
| Reject argument copying as a general optimization | In chains A3 reduced output 43.5% but total tokens only 1.6%. Success fell 171 → 169/180 and four trials sent new unnecessary values to the model. |
| Reject blanket filtering, ranking and projection | On tables, baseline → filter → all three was 173 → 209 → 172/240. The combination saved 15.1% of tokens vs baseline but lost 48 previously successful trials. Filtering alone sent one new unnecessary observation on a separate development panel. |
| Keep evidence for short prose | In 100-row tasks requiring a sentence, raw → ranked rows with supporting fields improved 10 → 68/72 and saved 83.0% of tokens. Selected IDs alone passed 42. The grader checked IDs, order, evidence and form, and missed misleading prose. |
| Reject replacing evidence with computed facts for a model to reinterpret | On 240 development trials, raw results passed 170, facts alone 82, facts with tools closed 146 and direct replies 223. This does not isolate the cause of the loss. |
| Hold caching, reject blanket routing changes | The duplicate cache had no hit. Restricting related tools saved 27.3% of tokens but introduced a scope violation. Closing tools once evidence was complete saved 22.9% but lost 39 previously successful trials. |

**No automatic execution recommendation.** The annotations supplied target roles, corrections, field bindings and output grammar. Subtracting prohibited tools already identified the required read set in 386/400 questions. The decision code saw no answer key or future tool results. With a simulated 99% precision and 40% offer rate, All reached 265/300 vs 249 baseline (realized precision 99.17%, recall 39.67%). In a separate stress test, holding one wrong interpretation fixed across all three repeats produced out-of-scope values in the answer in 20 of 377 substitutions. This precision concerns a whole interpretation per request. Aggregate accuracy cannot grant access. No real writes were possible.

[Paired outcomes](https://github.com/rdlabo-dev/agent-inside/blob/bc552642a662e7a8b42fe1d8906cd5d95362be06/experiments/partial-semantics/evaluation/oracle/paired.jsonl) · [118 aggregate rows](https://github.com/rdlabo-dev/agent-inside/blob/bc552642a662e7a8b42fe1d8906cd5d95362be06/experiments/partial-semantics/evaluation/oracle/panels.csv) · [Sensitivity](https://github.com/rdlabo-dev/agent-inside/blob/bc552642a662e7a8b42fe1d8906cd5d95362be06/experiments/partial-semantics/evaluation/oracle/noise.csv) · [Actual provider usage](https://github.com/rdlabo-dev/agent-inside/blob/bc552642a662e7a8b42fe1d8906cd5d95362be06/experiments/partial-semantics/evaluation/oracle/usage.csv)

### Earlier parser and label study

The [offline parser](https://github.com/rdlabo-dev/agent-inside/blob/bc552642a662e7a8b42fe1d8906cd5d95362be06/experiments/partial-semantics/evaluation/README.md) measured 95.45% precision and 52.90% recall on individual facts. Field matching abstained on 192/192 examples. The oracle assumes an interpretation for a whole request. These precision measures have different denominators. The label control improved answers when definitions disappeared, a situation the five-step oracle screen never reached.

<details>
<summary>What worked at the tool limit, what failed and why</summary>

A result such as `{"length":120}` loses its unit when the last allowed lookup removes the tool definition from the final request. **The most promising change was to keep the previously disclosed field label with the actual value, only when that definition disappears.** These earlier prototypes remain separate from the SDK.

- [Field labels](https://github.com/rdlabo-dev/agent-inside/blob/bc552642a662e7a8b42fe1d8906cd5d95362be06/experiments/partial-semantics/evaluation/labels.mjs) use the verified public fields and result. This 693-byte function reproduced all 468 labeled outputs in the four relevant comparisons, byte for byte, without a parser.
- [The Rust/Wasm prototype](https://github.com/rdlabo-dev/agent-inside/blob/bc552642a662e7a8b42fe1d8906cd5d95362be06/experiments/partial-semantics/README.md) links partial facts from utterances, tool descriptions, schemas, arguments and observations. It retains source spans, JSON paths and the distinction between requests, prohibitions and observations.

The first prototype gives the model a tool response like this, leaving the user message, stored history and app result intact.

```json
{"fields":{"length":"Length in cm"},"data":{"length":120}}
```

#### What worked at the same tool limit

Each row compares plain results with labeled results, holding the initial instructions and limit fixed. Each new task ran three times per variant. Success requires the correct proposals, calls, arguments, count, observed values, completion and answer. Totals include failed attempts.

| New tasks | Limit | Successes | Total tokens | Tokens per success | Median inference time |
| --- | ---: | ---: | ---: | ---: | ---: |
| H · 32 questions | 1 | 43 → 84 of 96 | 83,791 → 89,241 | 1,949 → 1,062 | 3,239 → 3,216.5 ms |
| J · 48 questions | 1 | 84 → 92 of 144 | 106,237 → 109,846 | 1,265 → 1,194 | 3,178.5 → 3,202 ms |
| K · 16 conversations with a corrected target | 2 | 23 → 39 of 48 | 41,389 → 42,325 | 1,800 → 1,085 | 4,156.5 → 3,933 ms |

Labels **increased total tokens** and lowered tokens per success in all three. J's eight gains came from only three questions. The paired 95% interval for K's success difference was +25 to +41.7 percentage points. The median time difference ranged from −407 to +59 ms. **No consistent speedup was established.**

Keeping definitions available with a limit of three yielded 84, 92 and 39 successes respectively. The lower token totals against that control depend on changing the limit as well.

#### What we held back or rejected

| Decision | Evidence |
| --- | --- |
| Keep unit conversions experimental | Of 19 variants on 64 quantity tasks, UJ, UV and NV advanced. On 24 fresh tasks they scored 52, 51 and 45 of 72 vs 31 plain. UV showed conversions before and after lookup, used the fewest tokens per success (1,370) and made unsupported assertions in 4 of 15 unknown cases. Adding provenance and comparison verdicts in UJ raised false assertions to 9. |
| Keep call limits independent | With only one call, both formats failed all 24 K trials needing two reads. At two calls, plain passed 8/24 and labels 24/24. |
| Keep the graph internal | With definitions present in F, sending the graph at every stage yielded 58/96 vs 63/96 plain and consumed 365,241 vs 79,420 tokens. |
| Preserve original descriptions and tool availability | Offline, rewriting lost facts in 15 of 39 parsed descriptions. Filtering discarded 2 of 36 required tools. |
| Keep intent and access checks independent | Removing one instruction reduced prohibited reads in J from 11 to 3 of 36. Every variant still read in 3 of 12 prohibited K trials. One answer claimed to respect the restriction despite a recorded read. |

#### Where the parser failed

On 320 previously unseen Japanese, English, Spanish and Chinese texts, the parser recovered 566 of 1,070 expected facts from 593 predictions. Precision was **95.45%** (goal 99%), recall **52.90%** and language-macro recall **53.12%** (goals 40%). Specialist precision was **95.95%**. Only 53/272 texts with expected facts matched completely. It missed 33/69 negations.

**Field matching abstained on 192/192 cases**, including 128 with an answer. The explicit condition “Length at least 120 cm” selects HM15, HM39 and HM81 in cm, and only HM39 in mm. The original request for one continuous piece in #596 still needs the field and comparison inferred. This remains open.

[Offline scoring and external checks](https://github.com/rdlabo-dev/agent-inside/blob/bc552642a662e7a8b42fe1d8906cd5d95362be06/experiments/partial-semantics/evaluation/README.md) · [Live methods and limits](https://github.com/rdlabo-dev/agent-inside/blob/bc552642a662e7a8b42fe1d8906cd5d95362be06/experiments/partial-semantics/evaluation/live.md) · [All 73 aggregate rows](https://github.com/rdlabo-dev/agent-inside/blob/bc552642a662e7a8b42fe1d8906cd5d95362be06/experiments/partial-semantics/evaluation/live.csv)

</details>

</details>

## Impact on app users and developers

App and developer workflows stay unchanged. No SDK imports these experiments. Public types, defaults, prompts, approvals, permissions, storage, wire formats and billing are unchanged. Contributors can recompute the original ranking offline. Its SDK example requires a table declaration and a workspace build. The follow-up display reuses existing descriptions and requires no new app declarations or model calls. The follow-up prototypes and raw measurements remain local. No model credentials are needed for the checks below.

## Checks

- [Synthesis checks](https://github.com/rdlabo-dev/agent-inside/blob/90374b3e0e6b7196be6d01f8c0e9fe7e69a6cee8/experiments/partial-semantics/evaluation/synthesis/data.md) cover the frozen selection, three meters, independent scoring, interval estimates and the alternative step budget. The [external checks](https://github.com/rdlabo-dev/agent-inside/blob/90374b3e0e6b7196be6d01f8c0e9fe7e69a6cee8/experiments/partial-semantics/evaluation/synthesis/tau/README.md) validate the sample and cost totals separately.

- The offline extract matched the original three-rule function at 4,314 decision points on 1,800 recorded paths. The updated experiment passed the Rust test and 21 Node tests. Node.js 22 and 24 agreed on the summary. The uncompressed parser and label control still total 99,433 bytes (90,410 in the earlier optimized build). The separate oracle simulation is outside that size measurement. Rust fmt, Clippy, repository format and lint checks passed.
- Oracle runs used the [TypeScript SDK at e0bbe3e6](https://github.com/rdlabo-dev/agent-inside/tree/e0bbe3e669c354b6971b02f6a6c40eeff9962b87), Login with ChatGPT, `gpt-6-luna` and `gpt-6.1-terra`, effort `none` and up to six concurrent requests. The workflow study used a five-step limit, synthetic read-only services, ten development and ten held-out domains, four languages and deterministic scoring. No τ-bench material or LLM judge was used.
- The planned 14,136 logical trials reused controls and mapped to 9,020 distinct paths. Including separate numeric panels and follow-ups, the ledger records 25,863 paths and 18,683 physical requests (16,205,608 input and 426,196 output tokens). Identical requests could share replies within a question and repetition. Every path counts full costs, including failures. [The paired export](https://github.com/rdlabo-dev/agent-inside/blob/bc552642a662e7a8b42fe1d8906cd5d95362be06/experiments/partial-semantics/evaluation/oracle/paired.jsonl) covers 6,480 outcomes. Raw provider traffic stays local.
- The earlier A–K study used `f20f4187` and Luna. Its 8,952 trials on 256 synthetic tasks used 7,074 responses and 3,572,580 known tokens, excluding unknown usage from one recovered HTTP 504. Offline replay on `e0bbe3e6` matched all 17,742 logical requests and outcomes. These are separate counts.

```sh
cd experiments/partial-semantics
node --test tests/labels.mjs tests/oracle.mjs
node evaluation/oracle/summarize.mjs
# Rust 1.100.1 and wasm32-unknown-unknown are needed for the parser
node build.mjs
node demo.mjs
node evaluation/run.mjs
node evaluation/measure.mjs
```
