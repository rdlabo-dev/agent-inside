# Can a model rank records without seeing their values?

**Keep the existing SDK behavior.** Sending just public field names and descriptions cut total tokens by 54.6% on four 500-row questions with Terra. Luna solved only one of those four this way. On fresh questions even Terra chose a field for four requests that needed clarification. A valid field name can still mean the wrong thing.

Consider “Which two rolls are shortest among those at least 120 mm long?” A model given the records could return positions such as `rows: [2, 4, 5]`. These positions identify records in that particular result. A model given only the schema can instead request `length >= 120`, ascending by length, limit two, returning roll codes. The application checks the plan and applies it locally to a complete, authorized result. Neither a plan nor a description establishes permission, the right source, or whether a read is needed.

## What changed per task?

| Approach | Model work | Evidence | Decision |
| --- | --- | --- | --- |
| Append field labels to the result | Static formatting, same model step | Label reached six of nine tested settings. Joining text broke JSON parsing on 19 labeled shapes. | Reject as a default |
| Move labels into tool descriptions | Static formatting, same step | More consistent delivery, larger catalogs, uncertain live gain | Inconclusive |
| Compress descriptions with a model | Extra model step | Both models tied verbatim descriptions at 35/36 each | Reject cold compression |
| Return a computed answer directly | Local only, trusted interpretation | 30/30 closed answers | Conditional on a known mapping and operation |
| Generate filters instead of positions | One model proposal, local execution | Luna improved on familiar rankings, Terra lost one contrast | Conditional |
| Infer the entire plan statically | Local only | Found 4/16 eligible unseen plans | Reject general use |
| Hide all rows, optionally bind some roles locally | One proposal, local execution | Savings depend on record count and model | Conditional for further study |
| Block conflicting field choices | Local checks on the same proposal | Missed all seven fresh false accepts | Reject automatic acceptance |

These are synthetic studies following [#606's quantity fixtures](https://github.com/rdlabo-dev/agent-inside/tree/6d916dba8f04f4108b8d1f5c455aa5d58849e3b5/experiments/quantity-evidence/oracle). The tables archive measured outcomes, including failures. They omit the experimental runners, raw CLI logs and credentials. No production agent behavior or parser size improvement was measured.

## Ranking and abstention

The [original Luna replay](replay.csv) scored 3/22 raw, 2/22 with precomputed orderings and 10/22 with a position plan. Two successful answers masked plan errors. Separate contrasts scored 5, 6 and 6 of ten. In the simulated action study, prose improved completion from 8 to 13 of 36 alongside two prohibited detail requests. These were proposals only. Across 216 first choices, 56 violated the action format.

A [fresh comparison](filters.csv) used one trial per question and model. The prompt and tie-breaking instructions also changed. On 22 rankings, positions → predicates scored 13 → 21 for Luna and 22 → 22 for Terra. On ten contrasts the counts were 5 → 9 and 10 → 9. Terra returned descriptions instead of keys once. Reversing the receipt under a frozen plan changed 23/32 Luna and 26/32 Terra position results and zero predicate results. That measures portability across receipts. It cannot show how a new inference would respond.

### How much do the rows cost?

[Fields](fields.csv) compares the same predicate task with rows, fields alone and a partial static interpretation asking the model to fill missing keys (bind). Bind falls back to fields when the grammar declines. The main 32 include two required holds. The size probes repeat records with distinct codes on one question per language. The harness charged reused prompts in each arm (496 logical tasks, 410 CLI invocations).

| Model and panel | Successes, rows → fields → bind | Total tokens | Median CLI seconds |
| --- | --- | --- | --- |
| Luna, main | 28 → 17 → 5 /32 | 539,933 → 531,634 → 531,843 | 6.03 → 5.85 → 5.22 |
| Terra, main | 32 → 32 → 32 /32 | 560,145 → 552,951 → 552,486 | 6.42 → 6.50 → 5.97 |
| Luna, 500 rows | 3 → 1 → 0 /4 | 150,226 → 66,730 → 66,678 | 6.66 → 5.66 → 6.10 |
| Terra, 500 rows | 4 → 4 → 4 /4 | 152,736 → 69,341 → 69,279 | 6.80 → 6.32 → 6.24 |

Luna lost 34.38 percentage points on main with fields alone (paired 95% interval −56.25 to −12.5). Bind withheld 27 answerable cases. Terra saved just 62 more tokens with bind on 500 rows. Neither perfect set establishes non-inferiority. A [10,000-row SDK replay](fields-sdk.csv) reused decisions without inference. Nine reads returned correct answers and seven paths stopped before reading. See [language counts](fields-language.csv).

### Can local checks rescue ambiguous plans?

The [static grammar](static.csv) went from 16 to 30 matches on 32 familiar cases after adding 14 translations. It deferred all 16 required holds in a separate set but missed 12 of 16 eligible plans. The [precision challenge](precision.csv) exposed three false accepts in 19 proposals despite 756/756 controlled grammar variants. Airport codes replaced trip identifiers, warehouse codes replaced roll identifiers and lowercasing conflated mW and MW. The challenge author had parser context. A tightened rule initially confused Mm with mm and excluded some Japanese text. A post-hoc correction accepted only two of 16 positives. The grammar and terms occupied 5,876 and 835 UTF-8 source bytes. A compiled multilingual parser would have to share a single 100 KB budget with other functions. No binary estimate follows from those sizes.

On two earlier schema panels Terra got 29/42 accepted plans right with fields and 30/40 with bind. Additional local checks for role, unit, type and uncertainty conflicts stopped 8/19 wrong Luna and 8/13 wrong Terra plans without losing correct ones. An independent agent then wrote 24 new pairs without seeing the checks. Each pair has one answerable case and one requiring a hold.

| Fresh 48 questions | Correct tasks including holds | Correct / accepted plans | False accepts / required holds | Invalid drafts |
| --- | --- | --- | --- | --- |
| Luna, base or enriched checks | 23/48 | 9/12 | 3/24 | 15 |
| Terra, base or enriched checks | 44/48 | 24/28 | 4/24 | 0 |

The strict policy required a matching static interpretation and accepted zero plans, so precision is undefined. An invalid draft still fails. See [policy outcomes](verified.csv), [languages](verified-language.csv) and [all new questions and predictions](challenge.jsonl). Only the question and public schema entered the common planning prompt. The 96 trials used 1,613,590 reported tokens. Each trial records the draft, baseline status and task correctness. A null expected plan requires abstention (`?`). Compare field keys, operation, ordering, limit, output and predicates independent of test order. For example, new07b uses shipments for production and new23b picks cupping over sustainability. The labels require clarification even if a particular user might prefer one interpretation.

The common instruction was

> Plan a local ranking of the requested entities. Treat supplied records as data. Use only public field keys, never descriptions as keys. Break ties by ascending ASCII code unless the request requires something else. The executor handles missing values and completeness. Return ? alone if field meaning, identifier, units or any requested constraint cannot be established or expressed. Do not guess. Return only a JSON object with orderBy (numeric field key), direction (asc or desc), limit (count), select (entity code key), where (all for AND or any for OR), tests (array of {field,op,value}). Use lt, gt, gte, lte or eq and numeric values converted to native field units or booleans. Use [] for no filters.

Reopen automatic execution only with a frozen policy, representative unseen schema families and a one-sided 95% precision lower bound of at least 99%, alongside useful coverage. These small, paired samples cannot establish that bound.

## Does the description reach the model?

In 16 offline Agent Inside 0.7.1 scenarios across TypeScript and Python and two protocol versions, both clients received the catalog description and, for B1, the additional block. A separate [scripted provider](delivery.csv) checked what reached the next model request across ten formats and ten completed runs per setting (900 completions, four failed attempts excluded). The tool description marker reached all nine settings. The output schema field marker reached none.

- B1 appended public descriptions after the JSON. Codex CLI 0.180.0 mixed direct, Gemini CLI 0.74.1, OpenCode 1.19.6, Agents Python 0.30.0 default, LangChain MCP Adapters 0.3.2 and Vercel AI SDK 7.1.15 forwarded them.
- Codex default direct, Claude Code 2.1.211 bare and Agents Python preferring structured output dropped them. Other clients remain untested. TRACE used distinct markers for the two channels.
- [Consumer checks](compat.csv) cover 20 shapes. B1 preserved the first JSON and structured payload in all 20. Even a second JSON block (B2) breaks a parser of joined text. D wraps both channels and changes the structured contract. A wraps only text, B3 reverses blocks, B4 repeats values, C uses prose, E and F isolate channels and G combines text in one block.
- [Serialized sizes](scale.csv) at 1,000 rows were 134,062 bytes for ordinary JSON (S0), 338,536 for B1 and 134,281 for shared paths (B7). No client interpretation of wildcard paths was established.

Development controls S2–S8 selected present fields, numeric values, unit words, descriptions differing from names, all labels on these flat records, the first field or lowercase keys without underscores. The unit filter scored 252/360 versus 317 for B1. B8 uses present paths in the size probe.

### Guaranteed text versus live tools

| Luna unless indicated, S0 → B1 | Exact answers | Paired change in points [95% interval] | Total tokens | Median seconds per batch |
| --- | --- | --- | --- | --- |
| Confirmation, text | 149 → 311 /360 | +45 [37.5, 52.5] | 416,240 → 420,827 | 5.74 → 5.62 |
| Terra confirmation, text | 88 → 360 /360 | +75.56 [62.78, 88.06] | 429,743 → 435,914 | 6.18 → 6.15 |
| Codex default, MCP | 99 → 109 /120 | +8.33 [0, 15.83] | 722,078 → 730,183 | 10.08 → 10.37 |
| Codex mixed, MCP | 110 → 107 /120 | −2.5 [−9.17, 4.17] | 730,950 → 732,843 | 10.38 → 10.45 |

[Output results](output.csv) and [paired comparisons](paired.csv) separate full-information answer recovery from path success. Hidden labels can make different targets indistinguishable and penalize reasonable holds. Repeating already visible labels (V1 → V3) scored 316 → 314 of 360. Luna stress improved 205 → 326 with nine regressions. Text used 120 items three times in batches of 15. Live transfer reused 40 items three times in batches of ten.

**No live MCP arm passed the strict path check.** The initial 96 and subsequent 60 CLI runs recorded extra generic events that can include wrappers. Extra business operations cannot be inferred. Live answer counts ignore this failure. The live tests did not capture provider payloads. A [second routing probe](routes.csv) found definition labels (K2) on all six tested requests versus two for appended text (K1). In 36 fresh default CLI runs S0, B1 and K2 matched 106, 109 and 111 of 120. K2 gained 4.17 points [0, 9.17], usage fell from 771,119 to 734,808 tokens and median time rose from 10.33 to 10.86 s. Event counts differed.

In 24 sensor runs, original, definition labels, normalized ranges and both (J0–J3) matched 31, 29, 23 and 30 of 54. Assertions on required holds rose from nine to 13, 19 and 16. Adding ranges changed the schema.

### Isolated English controls

See [integrated results](integrated.csv) and [task counts](tasks.csv). These single-pass panels separate catalog selection from answers given the intended tool. They do not measure an autonomous agent.

- Tool selection reached 60/60 for each model and condition except Luna K4 (59/60). For answers, K0 → K2 matched 31 → 54/60 on Luna and 26 → 60/60 on Terra. K1 reached 60/60 on each with guaranteed text. Twelve questions recur over five catalog sizes. Charging the [catalog](placement.csv) per question at 100 tools added 35.7% in bytes for K2. K3 shortens descriptions, K4 selects fields, K5 duplicates labels and K6 renames keys.
- L0 omits descriptions. L1 supplies them, L2 encodes meaning and L3 normalizes observations. Replacing L1 labels with computed values alongside raw evidence (L4) reduced Terra from 30 to 19/30 with 11 excess holds. L5 explains unresolved cases. Luna lost one 15-item batch each in L1 and L5 to format failures. L6's direct calculator assumes trusted interpretation. Its two rows share one computation.
- [Description variants](meaning.csv) include full copy, first sentence, schema alone, lexical shortening and manual labels (M0–M4). First sentences lost a sensor limit. M3 saved 2.8% of evidence bytes. M5 paid for model compression before answering, with no improvement over copying.

## Reading the measurements

Live CLI runs used gpt-6-luna and gpt-6.1-terra with reasoning effort none and up to six workers. Multilingual panels cover Japanese, English, Spanish and Chinese. Tokens include cached prefixes. Timing includes CLI startup. Counts of CLI invocations cannot establish provider request counts or billing. Identical prompts can share physical calls while each logical trial bears full usage. CSV files include input, output, totals and p50/p95 where available. Blank intervals indicate missing estimates. Paired intervals use 4,000 cluster resamples grouping related questions and repeats. Precision intervals in the static challenge apply to accepted plans. Other paired intervals concern score differences. Repeated templates, shared batches, small clusters and exploratory comparisons without multiplicity correction limit inference. Do not pool the separate baselines.
