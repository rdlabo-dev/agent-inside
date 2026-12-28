# Offline trial protocol

Baseline is Agent Inside f20f41876658882ea4a8faa8ff8c92b40ecdac35.
Keep policy, approval, storage, packages and routing unchanged. No paid calls.
Exclude corpora, tools and generated artifacts from the source commit.

* Budget is the complete, raw, standalone wasm32-unknown-unknown module with graph serialization and tables, before gzip and before wasm-opt. Fail the check above 100,000 bytes. List loader size separately and compare Binaryen -Oz. Report memory separately.
* Latency is warm Node 24 on this host, 256 Unicode scalar values, including UTF-8 input, result copy and JSON decoding. Report samples, warmup, nearest-rank p50/p95/p99 and individual workloads, including many numbers. Separate first use.
* P0 means quantity, unit (including a currency), minimum, maximum, range. The exact metric requires the relation and both UTF-8 intervals, not just the number. All emitted P0 edges in each labeled sentence count, even unrelated extras. No prediction means undefined precision and a miss for every gold edge. No automatic success for empty graphs. Show totals and language breakdown. 98% precision and 50% recall are hypotheses. Controlled examples are development checks, not an estimate for arbitrary requests.
* Independently test UTF-8 spans, determinism, normalization, malformed inputs, over-limit policy, native/Wasm agreement and rejection of ambiguous bindings. Never convert an unscoped lexical marker into consent, an action or a bound negation.
* Freeze UD r2.19 test partitions listed in test/ud-sources.tsv before implementation. Use all sentences. No rules learned from this corpus. Evaluate digit nummod separately as a syntactic proxy. Report exclusions, unalignable spans, raw counts and zero-output languages. Use original text for inference. Never supply gold boundaries, tags, language or lemmas. Do not combine this proxy with hand-labeled semantic results or modify vocabulary after scoring it.
* Scripted application comparisons use all existing test/app-journeys.mjs scenarios with the same synthetic model responses, tools and assertions. Measure A (baseline), B (digits), C (anchors), D (graph) in shadow mode. No model sees the annotations. Compare calls and bytes exactly. Test preservation of number/role pairs on separate examples. Do not infer live success rates, token savings or routing accuracy from replay.

### UD projection before looking at parser results

* Parse the text field of every test sentence, including non-aligned ones. Report both data coverage and the count of skipped gold relations.
* For scoring only, remove whitespace to align complete surface token sequences with the text. If the strings disagree, exclude the sentence from alignment-based scores. Do not label component words of a multiword token unless their concatenation matches its spelling. Preserve exact source byte offsets across spaces. Do not use gold data when running MSP.
* UD gold is a decimal-digit-only nummod dependent paired with its head. Separately add the inverse of clf when the classifier attaches to a decimal number. Collapse subtypes. Compare exact pairs to MSP unit or quantity with an all-decimal source. This measures dependency correspondence, not semantic accuracy. Count all other predictions separately. Report unaligned eligible gold and all emitted edges. No gold for comparisons/ranges is assumed.
* Keep the original 15 language rows, count duplicated symbol probes only once in an additional deduplicated aggregate, and report the 55 free-form development cases separately.

### Separate semantic spot check after freezing the parser

Use an additional r2.19 partition in each language in test/blind-sources.tsv.
Take the first 50 digit-bearing sentences in ascending SHA-256 order of the
original text with the fixed prefix "msp-1|". Annotate all their decimal
expressions from the text before inspecting predictions. Use one reviewer
and store only offsets and IDs. No parser changes based on these samples.

Include adjacent units and calendar markers, explicit numeric bounds,
unambiguous ranges and counted noun heads. Attach number to a lexical noun
head, excluding separate adjectives, not to labels, ordinals or verbs.
For counters, count both a literal unit and a clear head. Calendar years
do not count the following noun. Standalone years without units, timestamps,
IDs, telephone numbers and index labels are not edges. For scaled amounts
require the multiplier in the number span. Count every extra prediction.
This is a small diagnostic on other text domains, not representative of apps.
