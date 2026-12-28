# Agent Inside integration study

This is an offline feasibility study, not a runtime change. The eight synthetic
output fields mirror read-only app lookups for dimensions, prices, shipments,
reservations and expenses. Each encoding changes only the description. Tool
names, field names, types, and returned JSON values stay fixed.

The existing [Agent Inside tool-description study](../../../benchmark/tool-descriptions/README.md)
and its [results CSV](../../../benchmark/tool-descriptions/results.csv) are
separate live evidence. In the content confirmation phase, full output hints
succeeded on 130/162 trials at 12,730 mean tokens, output field names on 126/162
at 6,860.62 tokens, and no hints on 121/162 at 6,315.56 tokens. Those figures
motivate comparing task success as well as token count; they are not outcomes
for the encodings below.

## Offline results

From the crate directory:

```sh
cargo run --release --bin schema_compress_eval
cargo run --release --bin schema_compress_eval -- --json
```

Original passes through the source; Phrase drops the article “the” and keeps the
first six remaining words; Semantic renders supported parser edges as compact
phrases with the relation cues retained; Semantic Diff additionally removes the
exact field-name word from the entity head; None emits an empty description.
Both semantic encodings keep the original verbatim if the graph abstains, its
shape is unsupported, or its spans and cue words do not cover the description.
For example, the product-length description becomes
`total length of product in centimeters`, or
`total of product in centimeters` next to the field `length`.

| Variant | Characters | Estimated tokens | Size / original | Facts preserved | Redundancy removed | Exact fallbacks |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Original | 407 | 104 | 100.0% | 21/21 (100.0%) | 0/8 (0.0%) | 0 |
| Phrase | 314 | 83 | 77.1% | 14/21 (66.7%) | 0/8 (0.0%) | 0 |
| Semantic | 396 | 102 | 97.3% | 21/21 (100.0%) | 0/8 (0.0%) | 5 |
| Semantic Diff | 377 | 96 | 92.6% | 21/21 (100.0%) | 3/8 (37.5%) | 5 |
| None | 0 | 0 | 0.0% | 0/21 (0.0%) | 8/8 (100.0%) | 0 |

Character count sums description-only Unicode scalar values; estimated tokens
sum `ceil(characters / 4)` per field, not provider tokenization or full prompt
size. Compression ratio is characters divided by Original characters. Semantic
relation preservation uses 21 manually annotated factual phrases (e.g.,
`including tax` and `in Japanese yen`), counted when their words still occur
in order and contiguously after punctuation, letter case and “the” are
ignored. Redundancy removed is the fraction of original case-insensitive
standalone field-name mentions removed. Neither measure tests paraphrase
equivalence or model understanding. In particular, the semantic variants'
100% fact preservation includes five exact fallbacks, not eight parses.

## Integration decisions

1. **Output schema description compression.** Try Semantic Diff on supported
   description patterns at the point where schemas are rendered for a model.
   Its 7.4% character saving here is modest; keep the original description as
   the source of truth, with verbatim fallback for unsupported fields.
2. **Redundant information removal.** Remove a name only when the field stays
   beside the description and the removed word is the entity head or part of
   it. Keep scope, units, inclusions and exclusions explicit; `price` does not
   say whether tax is included. None demonstrates why removal alone is not a
   quality metric.
3. **Tool output semantic preservation.** Change descriptions, never values,
   field types, or execution. Check gold facts offline and verify downstream
   answers against unchanged app results. Fallback preserves source wording,
   not a guarantee of correct interpretation by a model.
4. **Context compression.** Extract only supported relations as an auxiliary
   summary. Retain the original authorized text or exact spans for unresolved
   context, negation, and references; do not replace conversation history with
   an incomplete graph. Measure tokens and answer quality over whole turns.
5. **Tool selection.** Use compatible units, scopes or explicit targets as
   ranking hints among tools the app already allows and exposes. Abstention
   means no ranking signal, not exclusion. Compare incorrect selections and
   answers on paired questions with similar tool signatures.
6. **Model routing.** Consider inexpensive handling for well-formed, read-only
   requests with a supported and unambiguous pattern. Escalate uncertainty;
   validate on task success, latency, and cost before routing real traffic.
   Neither a graph nor a model confidence signal confers authority.
7. **Tool argument verification.** Detect potential mismatches between a
   proposed argument and explicit units, numeric bounds or negation. Clarify
   ambiguous cases. The app still validates schema, permissions, business
   constraints, and approval at execution; a matching parse must not bypass
   those checks.

## Run the live evaluation

The harness maps each synthetic lookup to an OpenAI Responses function. Because
the interface does not take an output-field schema, each function description
carries the same field/type declaration plus its variant-specific description.
This placement is a proxy for schema exposure, not a benchmark against the
production Agent Inside runtime.

Run a fixture check without credentials before the opt-in, billable run. Set
`OPENAI_API_KEY` in the environment through your normal secret manager and
set `OPENAI_MODEL` to a Responses-compatible model ID (use a dated snapshot
when available):

```sh
python3 scripts/eval_schema_live.py
python3 scripts/eval_schema_live.py --live --model "$OPENAI_MODEL" \
  --repetitions 3 --output target/schema-live.jsonl
```

Only synthetic text and canned read-only results are sent to the provider.
Response state is stored by the provider for tool continuation; don't substitute
private schemas or records. Each repetition evaluates all eight questions
against all five encodings, rotating encoding order. Every trial starts a fresh
turn with the same set of lookups. A successful two-request trial gets a tool
call, then returns the selected tool's unchanged canned JSON to elicit the
answer. There are no retries or writes to an app.

- **Answer accuracy:** a trial must choose the expected tool and return its exact
  expected scalar after whitespace trimming. Invalid calls, missing answers and
  errors count against accuracy; use JSONL outcomes to diagnose them.
- **Input, output and total tokens:** sum reported usage across the requests in
  each trial and report means over trials with known usage. Missing usage is
  null, not zero; the summary includes the usage denominator.
- **End-to-end latency:** wall time from building the trial requests to receiving
  and processing the answer, or reaching the failure outcome. The summary reports
  mean seconds per encoding, and the JSONL retains individual timings.

No live results for these five encodings have been measured. Compare paired
outcomes, including failures, before interpreting any token or latency savings.
