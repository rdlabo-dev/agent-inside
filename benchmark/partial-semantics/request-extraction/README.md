# When does a request change meaning?

[Study overview](../README.md) · [Scores for all 960 calls](trials.csv) · [Rejected approaches](#rejected-approaches)

A user asked for workshops where **the instructor** planned to borrow a loom. The only column about borrowing described **the assistant**. Luna quoted the instructor correctly in all three responses below.

| What Luna saw | Subject it returned | Property it returned |
| --- | --- | --- |
| Question alone | 講習会の講師 (workshop instructor) | 織り機を借りる予定 (plans to borrow a loom) |
| Question and columns | 講習会 (workshop) | The assistant plans to borrow a loom. |
| Question, columns and rows | 講習会 (workshop) | 講師が織り機を借りる予定 (instructor plans to borrow a loom) |

These are excerpts from three separate calls for `relation4`, Japanese request A, first repeat. The quote was `講師が織り機を借りる予定`. Even the last response has no evidence about the instructor in the table.

**Test preserving who or what each condition describes before showing the columns.** Freezing the whole interpretation is harder to justify. With the question alone, only 94 of 192 responses captured the complete request.

## What changed with each input?

We asked Luna to restate the request in a structured form before any calculation. Each condition had a subject, property, comparison, value and supporting quote. The model also returned a sort field, direction and count. It could return `?` if the request was unclear.

| Input | Subject and property retained | Complete request | Mean tokens | Median / p95 (ms) |
| --- | ---: | ---: | ---: | ---: |
| U · Question only | 171/192 (89.1%) | 94/192 (49.0%) | 435.0 | 3,104 / 4,604 |
| D · U plus column names and English descriptions | 293/384 (76.3%) | 212/384 (55.2%) | 468.0 | 3,038.5 / 4,799 |
| R · D plus all rows and the completeness flag | 295/384 (76.8%) | 185/384 (48.2%) | 625.6 | 3,139.5 / 4,697 |

**Retained** requires a distinguishing term in the user's language in the subject or property, with evidence for the property in that condition. A short quote can support the property. A quote alone cannot establish the subject. An opposing term in any subject, property or partial quote disqualifies the response. The check ignores the value field. **Complete** also requires the right comparisons and values, all and only the requested filters, the right ordering and the right count. These are literal checks. They can miss paraphrases, and neither measures final answer accuracy.

| Paired change | Lost retention | Gained retention | Retention change (95% interval) | Complete request change (95% interval) |
| --- | ---: | ---: | ---: | ---: |
| Add columns (U → D) | 79 | 30 | −12.76 pp [−22.66, −2.34] | +6.25 pp [−4.43, +17.45] |
| Add rows (D → R) | 41 | 43 | +0.52 pp [−4.69, +5.73] | −7.03 pp [−15.36, +0.78] |

Each question had two versions of the column descriptions. In one the field described the requested subject. In the other it described its counterpart. We paired each U response with both versions, giving 384 comparisons and only 192 U calls. Intervals are exploratory, in percentage points (pp). We resampled the 24 services together with all their requests and repeats 5,000 times.

## Which responses actually switched subjects?

A missing term can mean a different phrasing. We found the opposing subject in the structured subject or property fields of 38 responses. In an exploratory check we counted a substitution when only the opposing subject appeared in those fields, and a mixture when both appeared. Quotes and values are excluded from this distinction.

| 192 calls per row | Retained | Opposite present | Opposite alone | Both subjects | Opposite alone with a correct quote |
| --- | ---: | ---: | ---: | ---: | ---: |
| U | 171 | 0 | 0 | 0 | 0 |
| D, matching column | 149 | 0 | 0 | 0 | 0 |
| D, conflicting column | 144 | 22 | 18 | 4 | 12 |
| R, matching column | 148 | 0 | 0 | 0 | 0 |
| R, conflicting column | 147 | 16 | 13 | 3 | 6 |

All 38 responses with the opposing subject occurred with conflicting descriptions. In 30, the returned property copied the opposing description verbatim. Yet even matching columns reduced measured retention. For D the difference between conflicting and matching versions was −2.60 pp [−11.98, +6.77].

- **Adding rows changed which requests failed.** Of the 18 D substitutions, five persisted with R and eight new ones appeared. Only six of the other 13 regained measured retention. The substitution rate changed by −2.60 pp [−9.38, +3.65] on conflicting inputs.
- **Retention by language.** Retention in English was 89/96, 138/192 and 141/192 for U, D and R. In Japanese it was 82/96, 155/192 and 154/192. Allowing terms in either language and matching whole field descriptions gave 171, 299 and 304 retained overall. All column descriptions were English.
- **Extra filters appeared.** After covering every required filter, Luna added more in 34/192, 29/384 and 71/384 calls. In one Japanese example, asking for the two shortest setup times produced a filter for setup times below two. Of 21 R cases with matching columns and an extra numeric filter on the sort field, replaying that filter against the intended selection erased all candidates in six, left the top results unchanged in 11 and started from an empty set in four. The six losses included repeats across three services. This was an offline diagnostic.

## Rejected approaches

| Expected benefit | Check and result | Decision and reason | What would justify another test? |
| --- | --- | --- | --- |
| Freeze the entire request before lookup | U retained 171 subjects but only 94 complete requests out of 192. | **Reject as a default.** Early extraction can also freeze a wrong comparison or count. | Retain the subject independently and test final answers on new services, including absent fields. |
| Treat a correct quotation as proof of the selected subject | In 18 of 31 substitutions, the same condition still quoted the requested subject correctly. | **Reject.** The property can belong to someone else. | Establish which subject owns the observed property independently of the quote. |
| Send all rows to correct the interpretation | R added 33.7% tokens per call over D. Retention rose by two responses out of 384. | **Reject as a general remedy.** The interval includes gains and losses, and extra filters increased. | Test where values are actually needed, counting excess filters and total cost. |
| Add an extraction call to every lookup | In a separate planning study, both repeats used the opposing column on 72 of 96 conflicting questions. This study retained the requested subject twice on 62 of those 72 with U and 48 with R. | **Hold.** The prompts and available context differed. We never fed the extracted request into the earlier planner. | Compare the full path with ordinary lookups, including abstention when the requested field is absent and the cost of any extra call. |

## Check the comparison

We reused a development set of 24 synthetic services, two languages, two contrasting requests per language and two repetitions. Requests differed by a component, time or participant. Half the services combined a second condition with a second distracting description. We cannot isolate those two effects or separate the meaning of the added text from its length.

Each call started fresh with the same instructions and output format. We omitted the tool name and arguments, held row values fixed when swapping descriptions, shuffled question blocks and reversed the order of the five calls on the second repeat. The extraction rubric was fixed before collection. No model graded responses.

All 960 calls to `gpt-6-luna` through ChatGPT sign-in completed on their first attempt with reasoning effort `none` and at most six in flight. No response was invalid or abstained. Input and output tokens were 65,890 and 17,631 for U, 146,252 and 33,462 for D, and 205,228 and 34,997 for R, totaling 503,460. Median latency changes were −65.5 ms [−174, +80] and +101 ms [−24.5, +206]. Neither established a speedup.

[Each CSV row](trials.csv) records one call from dispatch to completion. Queue time, tool execution and final answer generation are outside this measurement. Group by `stage` to total tokens and compute the median and nearest-rank p95. Pair on service, language, request and repeat, keeping the column version fixed between D and R. For the intervals, draw 24 services with replacement per sample from the sorted list using one Python `Random(20261231)` instance and its `choices` method. Use sorted estimates 125 and 4,875 (one-based).

- `retained` and `complete` are the main scores. `bilingual` is the alternate retention check. Flags use 1 for yes and 0 for no.
- `opposite` distinguishes substitution from a mixture in the subject and property fields. A blank indicates neither. `correct_quote` flags substitutions with a literal quote naming the intended subject in that condition. `copied_description` flags an exact copy of the opposing description in a property.
- `extra_filter` counts surplus filters only after satisfying the requested ones. `rank_filter` identifies the numeric subset on the sort field. `ranking_replay` records the simulated effect where the column matched. Blank means untested.
- `prior_uses` counts uses of the opposing column across the two earlier planning calls for that question. It repeats on conflicting rows and is blank elsewhere. Count it once per question. Those calls contribute no tokens or latency here.
