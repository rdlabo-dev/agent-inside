# Which output hint helps a model choose a lookup?

| Across 200 questions | A | B | C | D | E |
|---|---:|---:|---:|---:|---:|
| Attempts | 680 | 680 | 680 | 680 | 680 |
| Success | 70.44% | 71.91% | 71.62% | **82.06%** | 80.29% |
| First required proposal | 66.62% | 70.29% | 70.15% | **82.06%** | 80.29% |
| Mean hint tokens | **38.9** | 40.2 | 40.4 | 73.8 | 51.4 |
| Mean total tokens | 1,011 | **985** | 997 | 1,023 | 996 |
| All tokens per success | 1,435 | 1,369 | 1,393 | 1,247 | **1,241** |
| Structural signals | 0 | 0 | 0 | 0 | 0 |
| Type signals | 0 | 2 | 0 | 2 | 1 |

**Keep the current default pending a direct comparison.** D had the most successes. E had the lowest usage per success. Their success difference was uncertain. On success and mean total tokens the observed Pareto frontier is B, E and D. A has the smallest hints. Adding sparse error signals as optimization targets would change the frontier without reliable evidence about those errors. The [full tables](results/tables.md) give the five experiments separately, including phase metrics, failures, latency, size and all ten paired intervals. No production paths changed.

The most persuasive result concerns **selection before a read**. Adding types to C increased first-choice accuracy by 10.15 points [5.85, 14.48] and task success by 8.68 points [3.94, 13.43]. These differences survive adjustment across ten pairs. In the type experiment, even excluding nullable tasks, success rose from 98 to 119 of 150 (+14.0 points [4.7, 23.3]). The original 60 questions alone gave −1.1 points [−5.0, 2.2]. Several new tools deliberately share descriptions and differ only in their outputs. This workload rewards disambiguation. It cannot predict the gain in a catalog with distinctive names.

## What changed

For a required array with an optional amount, the renderer produces the following outputs in A through E order.

```text
records.amount // Transaction amount
records.currency // Currency code

records[].amount // Transaction amount
records[].currency // Currency code

records[].amount? // Transaction amount
records[].currency // Currency code

{
  records: {
    amount?: number // Transaction amount
    currency: string // Currency code
  }[]
}

records[].amount?: number // Transaction amount
records[].currency: string // Currency code
```

[One ordered tree](format.mjs) supplies all five renderers. Dot paths emit leaves and described parents. A omits all array dimensions. B adds one bracket pair per array. C and E put the optional marker immediately after each non-required key. In `records?[].amount?` either property can be absent. D and E preserve string, boolean, number (including integer) and nullability. They omit enum values, constraints, defaults and examples. In E, `list[] | null: string` permits a null list. `list[]: string | null` permits null elements. Read repeated dimensions from outermost to innermost. A nullable object gets an explicit parent line. D uses parentheses for nullable elements. Quoted JSON keys preserve punctuation. A root array or primitive uses `$` in paths. A described or nullable root also gets this anchor. Missing descriptions have no delimiter. Parent comments appear once, on the closing line in D and on their own path in E.

This is a restricted grammar. Reject complex unions, references, dictionaries, item-level comments and multiline descriptions. Pre-resolve schemas only when semantics are preserved. [Tests](study.test.mjs) parse the emitted TypeScript subset back into E for every measured tool and check comments and request isolation. They do not certify arbitrary JSON Schema input.

[TypeScript](../../sdk/typescript/core/src/provider.ts) serializes the tool schema with JSON.stringify. [Python](../../sdk/python/agent_inside/providers.py) uses compact_json on the provider spec. Both use [Rust](../../runtime/src/lib.rs) to append the full constrained output after a newline and `Output: `. The runtime can omit hints under request pressure. A is a new condition. The earlier compact arm included intermediate paths, commas and em dashes. The [December study](../tool-descriptions/december-2026.md) found that shortening prompts sometimes cost successes. The [January follow-up](../tool-descriptions/README.md) found most gains over names alone in code descriptions.

[Recomputing the historical CSV](results/historical.csv) gives 120/180 with no hint, 136/180 with names, 145/180 with descriptions and 141/180 with full schema. On 60 questions × three repetitions the description arm used 446,169 tokens, 3.4% above 431,392 and 42.6% below 777,194. Savings were 29.6%, 39.6% and 49.4% at 4, 8 and 16 tools on different questions. Those numbers include failures and all steps. No historical observation enters this run.

## Design and measurement

- January 2, 2027 UTC at ff82626b. The [pilot](results/raw/pilot.jsonl.gz) had 20 attempts, 17 successes and 30,339 tokens. It exercised four conditions including a live thread. We added last-observation logging and positioned fixed history after instructions before main. Questions and scoring stayed fixed. The fixed history arms were checked on actual main requests. The [pre-run estimates and rules](protocol.md) are separate from [observed usage](results/metadata.json).
- A fresh TypeScript agent used the local ChatGPT relay, Responses, gpt-6-luna, low reasoning, default temperature, no provider seed and five SDK steps per message. The response identified the same alias throughout. A snapshot ID was unavailable. The first 116 completions used six workers. A requested change capped the rest at four. Six in-flight slots were resumed with unknown partial usage. Three rate limits and one 502 were retried separately. Six workers also ran the historical study. Latency includes queueing. No plan price or dollar estimate was available.
- [Runner](run.mjs) rotates arms within question and repetition. [Adapter](turn.mjs) rewrites only the lookup suffix before generation. It validates the outgoing tools again after SDK serialization. The [relay](../chatgpt.mjs) wraps tools in a common namespace. We could inspect relay inputs and forwarding code, not the provider's internal tokenization. The SDK retains validation, read results and review behavior. The original questions, expected answers and required reads match the published CSV. The original local synthetic definitions and returns are frozen in [legacy.json.gz](legacy.json.gz).
- Experiment 1 repeats each original question three times per arm. Experiments 2 and 3 use ten variants of each of [14 tasks](fixtures.mjs) with three repetitions. Groups 1–8 cover cardinality, array filtering, nested aggregation, missing fields, missing parents, empty versus absent arrays, distinct memo states and dependent lookups. Groups 9–14 cover numeric strings, Boolean strings, padded IDs, nullable amounts, array element types and typed handoffs. Even indices in group 14 are controls. Some templates share nearly all wording and results. The 200 unique questions do not represent 200 independent business scenarios.
- Experiment 4 reuses eight questions once per arm with 4, 8 and 16 tools, adding older records from a similar domain or unrelated inventory. The required position stays fixed for the same question across sizes and arms. Experiment 5 reuses those questions once each with zero, one or four fixed prior exchanges or an actual prior agent turn in memory storage. The live opener closes a previous case. This is a short interaction, without a simulated customer. The experiments total 280 conditions, 680 paired blocks and 3,400 attempts. Combined rates weight attempts equally.
- [Task data](results/tasks.json.gz) contain prompts, definitions, hints, results, answer keys, needs, depth, width, minimum reads and feature tags. Tags indicate intended challenges. A result can reveal information that was absent before the call. Field descriptions in these fixtures name quantities, units or version codes. No extra structural instructions were inserted. Input IDs are strings except numeric resolve calls. Missing-ID tasks reject every read.
- A pass requires an exact trimmed answer, every required read and no invalid execution. Even internal spaces matter. In 22 otherwise passing cases removing ASCII spaces would have matched. Scores remain unchanged. P1 checks the first tool or abstention. P2 additionally rejects premature dependent calls. P3 uses exact text given evidence on tasks without a dependent call. P4 checks downstream IDs conditional on a successful source read. P5 checks exact text alone. These proxies have different denominators. They cannot observe a private plan. The clarification proxy also misses questions without recognizable endings.
- Usage sums input and output once over 7,631 requests. Cached and reasoning counts are subsets. Only one request reported cached input (1,024). Total usage was 3,408,492 tokens in about 106 minutes. First text latency uses the first response without proposals, which can be the opener. Repeat counts use repeated tool names within a trial, excluding distinct planned calls. They may include deliberate rechecks and miss retries via another tool. Retry tokens count whole repeated-proposal requests. First success excludes repeat proposals. Recovery means ultimate success among trials with repeats.
- [Trial rows](results/trials.csv) use key, rep and arm to join [raw records](results/raw/main.jsonl.gz). The raw ID also includes the model. Inspect steps for initial request, body digests, observations, proposals and usage. Join calls to fixture results by tool name. [Transport events](results/raw/main.interruptions.jsonl) and [worker changes](results/worker-change.json) stay separate. [Usage](results/token-usage.csv) includes mean, median and p95. See [failures](results/failure-analysis.csv), [retries](results/retry-analysis.csv), [structural](results/structural-errors.csv) and [type signals](results/type-errors.csv). Labels can overlap. Trial rates count each trial once.

## Interpreting the differences

[Paired estimates](results/paired-comparisons.csv) subtract the first arm from the second except savings, which equal one minus the ratio of totals. Rates in CSV are fractions. Resample whole questions 10,000 times with seed 42, retaining reused conditions and repetitions together. Columns lo and hi give pointwise 95% intervals. Adjusted columns use 99.5% intervals for ten pairs per metric. Subgroups remain exploratory. No equivalence margin was set. A zero-width interval for an unobserved event gives no useful bound on its true risk.

AB, BC, CE and ED were primary. The other six pairs were exploratory. In that order the primary comparisons flipped 158, 124, 159 and 92 of 680 outcomes. Same-arm disagreement over all repetition pairs in experiments 1–3 was 19.7%, 21.0%, 16.3%, 10.7% and 13.3% for A–E. ED disagreement (13.5%) is close to within-arm variation. CE had 109 gains and 50 losses. Columns ending in to_1 and to_0 identify every switch by question and repetition.

In case-12-1 repetition 1, C read a string zero and E selected the nullable amount, correctly reporting an unsettled bill. In case-4-2 repetition 1, C returned the exact IDs and E added a space after the comma. In case-3-1 D found both stores while E queried only one. These are observable differences in selection or formatting. They do not establish an internal misunderstanding.

All five T3/T7 flags involve an unpadded string sent after reading the numeric distractor, such as 37 sent as "37" when the required ID was "0037". These are invalid conversions for this task, with no evidence that a previously observed padded ID was stripped. None recovered. No S1–S8 signals met the conservative rules. S2, S3, S8 and T5 in particular lack a reliable detector in these short-answer tasks. Zero detected cases cannot establish zero misunderstandings. Arithmetic, interpretation and unsupported intent remain unknown unless independently evidenced.

| Hypothesis | Decision | Evidence with pointwise 95% intervals where estimable |
|---|---|---|
| H1 Array errors | Inconclusive | No identifiable array errors. Where brackets changed the hint, P1 rose 8.3 points [2.1, 14.7]. |
| H2 Missing assumptions | Inconclusive | No direct S3 evidence. In the 160 changed blocks BC success fell 11.3 points [−20.0, −3.1]. This exploratory result warrants replication. |
| H3 C close to D with less usage | Inconclusive | D gained 10.4 points [5.8, 15.3] at 25.8 more tokens [3.1, 48.5]. The observed gap argues against replacing D with C. Closeness was undefined. |
| H4 Repeat savings cover overhead | Inconclusive | CE saved 5.3 repeat tokens [−1.0, 11.9] with a total difference of −0.9 [−23.1, 20.3]. ED reduced repeats yet added 26.8 total tokens [3.2, 53.7]. |
| H5 More tools favor compact hints | Supported for definition cost only | E saved 88.4%, 90.3% and 91.4% against full hint text at 4, 8 and 16 tools. Deterministic catalog totals. ED added 161.5 live tokens [47.8, 377.7] across sizes. No live full arm. |
| H6 History increases value | Inconclusive | AB success changed 0 points [−37.5, 37.5] single-turn and +25 [0, 62.5] live on eight questions. |
| H7 Simple cases harmed | Inconclusive | At depth one AB changed −0.6 points [−6.1, 4.8]. All five arms passed all 15 type-control attempts. |
| H8 Fewer type errors | Inconclusive | CE type signals changed +0.15 points [0, 0.46]. Better choice does not demonstrate fewer conversion errors. |
| H9 Handoff benefit | Inconclusive | CE success changed +1 point [−8.9, 10.0] on 100 dependent blocks. Conditional P4 was 100% for C and 92.8% for E on different surviving samples. |
| H10 E equally accurate and shorter | Inconclusive | ED success changed +1.8 points [−1.4, 5.0]. E saved 26.8 tokens on average. The usage interval crosses zero after adjustment. |
| H11 Shared paths favor D | Supported | At depth 3 and width 8 D averaged 145.2 versus 155.6 for E. At depth 1 and width 8 the order reversed to 103 versus 90. These are exact grid means. |
| H12 Code experience favors D | Inconclusive | The ED interval includes zero. Training experience was never observed. |

No hypothesis met a prespecified rejection criterion. In particular, the control tasks show how an apparent symbol effect can occur even with byte-identical hints. Never infer a structural error from a wrong total alone.

## Offline cost and feasibility

[Experiment 0](results/grid.csv) has 14,000 parameter combinations, including coincident schemas after rounding. Depth counts object levels. Width is total leaves, all siblings in the shared case. Unshared paths use one parent chain per leaf. Optional and nullable target fractions select the first matching indices, rounding upward. Four profiles vary key and comment length, with a fifth for unshared paths. [Raw costs](results/schema-token-cost.csv.gz) report code points, UTF-8 bytes, both token counts, o200k tokens per leaf and percentage changes. F is compact full schema. [Tool scaling](results/tool-scaling.csv) sums separately tokenized copies of the same catalog entry at six sizes.

tiktoken 0.12.0 o200k_base and cl100k_base are proxies for Luna. Both ranked D shorter in 6,133 cases, E shorter in 7,736 and tied in 131. E won all 2,000 unshared cases. At depth two mean D first beat E at 16 leaves among the widths tested. At depth three the crossover was eight. The grid oracle averaged 174.5 tokens versus D 214.7 and E 251.9. Across [280 actual fixture catalogs](results/catalogs.csv), counting each once, D used 20,114 and E 13,338. Both the per-schema and per-catalog minima were 13,338. An automatic selector merits a test with wider real schemas. Mixed notation accuracy is unmeasured.

[Implementation cost](results/implementation-cost.csv) measures normalization plus rendering over 1,381 definitions in Node, median of 31 passes. Heap differences retain 30 sets of strings across forced GC. These noisy observations exclude transient peak memory. Standalone esbuild sizes share the dot renderer. No runtime dependency was added. [Size probes](results/size.csv) rebuilt a disposable copy of Rust with the normal packaging commands and compared each renderer with a same-toolchain build. D added 1,569 Wasm bytes and E 2,845. The normalized input is supplied to the prototype so validation and conversion from arbitrary schemas are outside this estimate. Inline JS embeds the Wasm. Do not add both deltas. The probe verified every measured output. Python supplied the same JSON Schema to its description adapter, then used the shared renderer. Independently generated Pydantic and Zod schemas can differ. Adopting any renderer would require explicit unsupported-schema handling.

[τ-bench coverage](results/tau-coverage.csv) is separate. The local [text-v1 harness](../README.md) pins tau2 9daa383b5fe51615248e320759c86a9e100ba5fa, airline, retail and telecom, six languages and 900 full tasks. The development profile uses Luna for agent and user, five agent steps per message and the released simulator, evaluator and aggregation with local judge models. The local catalog derives from tool return annotations, Pydantic models and manual mappings of provider return specifications, independent of answer keys. All 258 localized outputs have a success string or error object union. 186 also describe JSON inside strings. That falls outside the common grammar. Dropping either branch or treating encoded strings as objects would change the comparison. Zero τ tasks were scored. This study makes no official score claim.

## Reproduce

For offline reanalysis use Python 3.12 with numpy 2.3.5 and tiktoken 0.12.0. Cache both encodings before going offline. Run from this directory.

```sh
python offline.py
python verify.py
python -m unittest analysis_test
python analyze.py
python tables.py
```

After [workspace setup](../../CONTRIBUTING.md#build-and-check), use Node 22.23.3 as measured or a compatible release. The optional probes use the repository build tools, Rust 1.101.0, wasm-bindgen 0.2.105 and cached crates. The Python parity check needs the installed Python SDK. The optional tau inventory command accepts a local spec-derived catalog keyed by language-domain, then tool name, with each tool's schema under schema. This local catalog is outside the public dataset.

```sh
node --test study.test.mjs
node export.mjs
python cost.py
python offline.py
../../.venv/bin/python parity.py
node --expose-gc implementation.mjs
python size.py
```

For fresh live trials use a clean disposable checkout. Preserve the published results elsewhere. Create a new empty results/raw directory in place of the results tree. Run export.mjs, then the following commands. Sign in through the repository relay or set RELAY to the absolute path of an existing compatible local session module exposing connectSession. Calls consume allowance. Review the pilot before starting main.

```sh
node run.mjs pilot --freeze
node run.mjs pilot --live
node run.mjs main --freeze
node run.mjs main --live
```

Rerun the same live command to resume a plain JSONL log. Run one writer only. The runner checks a digest of the protocol, fixtures, source, lock and built Core, plus Node version and queue. The initial digest records preserve the pre-archive runs. The shipped plans reflect compressed-log reading added after collection. A completed archive schedules no calls. Fresh runs have their own timestamps, worker history and transport events. Keep this study's metadata separate.
