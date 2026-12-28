# Semantic Parsing Golf

A standalone experiment in extracting certain local semantic relations without
guessing at the whole meaning of a prompt. It uses no external dependencies,
network, models or language setting. It does not execute actions or replace an
application's intent, authorization or approval checks.

```rust
use semantic_parsing_golf::{RelationKind, parse};

let graph = parse("5000円以下の赤ワイン");
let maximum = graph.relations.iter()
    .find(|edge| edge.kind == RelationKind::Maximum)
    .unwrap();
assert_eq!(graph.nodes[maximum.head].span.text(graph.source), "赤ワイン");
assert_eq!(graph.nodes[maximum.dep].value, Some(5000.0));
```

Spans are half-open UTF-8 **byte** offsets in the original input; node IDs are
indices into `nodes`. The graph borrows the source, not copied token text.
`abstained` means no relation could be asserted, even if a scanning variant found
numbers. Conversely, a non-abstained graph may still omit uncertain parts of an
input. The benchmark below quantifies precision and recall on labeled fixtures,
not on a representative sample of arbitrary text.

Use `Variant::A` through `Variant::F` with `.parse(source)` to compare the
number/symbol baseline, structural scanner, finite-state cascade, local
composition, packed cue-table matcher, and selective anchor-island composition
respectively. `parse(source)` defaults to F. F recognizes closed lexical and
structural patterns; it does not infer arbitrary entities or disambiguate
arbitrary clauses in any language.

## Source size

`./check-sizes.sh` uses `gzip -9 -n` and counts each source file as a separate
gzip member. The sums include graph types, shared parser code and cue data, even
when some of that code is not used by the named tier. Only `golf.rs` is entirely
self-contained as a single file. Its API returns compact
`(number, optional unit, entity)` byte-range tuples; the others return graphs.

| Module | Gzip budget | How it extends Golf |
| --- | ---: | --- |
| `golf` | 1,000 B | Count patterns and identifier guard |
| `tiny` | 5,000 B | Unicode digits, bounds, explicit negation, price scope |
| `micro` | 10,000 B | Multilingual cue tables, range, comparison and condition patterns |
| `small` | 50,000 B | Full SAIC tier, product-length schema pattern |
| `maximum` | 100,000 B | Broader unit and connector lexicons |

## Build and verify

```sh
cargo test
cargo clippy --all-targets -- -D warnings
./check-sizes.sh
rustup target add wasm32-unknown-unknown
cargo build --release --target wasm32-unknown-unknown --lib
```

From Wasm, call `spg_alloc(byte_length)`, copy UTF-8 into exported memory,
then call `spg_parse(pointer, byte_length)`. A null allocation pointer is
valid for length zero and indicates failure for any nonzero length.
Status `0` means success; status
`1` means invalid input and clears the previous result. Free the input using
`spg_dealloc(pointer, byte_length)` once. Read the JSON by copying the bytes
from `spg_result_ptr()` and `spg_result_len()` before the next parse call. The
JSON contains byte spans and does not duplicate the input text. Refresh the
host's view of exported memory after allocation or parsing, since they may
grow memory.

## Benchmark and optimization loop

Run the following from this crate on Linux (Rust with the Wasm target, Python 3,
`gzip`, and GNU `/usr/bin/time`). No network, third-party libraries, or model
credentials are needed once the Rust targets are installed.

```sh
cargo run --release --bin bench -- --dev-only  # development: does not open eval.json
cargo run --release --bin bench                # final: dev and held-out eval
python3 scripts/measure_size.py
python3 scripts/generate_charts.py
```

The final command writes the [measured optimization log](docs/optimization.md)
and the SVG charts: [size vs. accuracy](docs/charts/pareto_size_accuracy.svg),
[variant precision and coverage](docs/charts/variants_comparison.svg), and
[latency and throughput](docs/charts/latency_throughput.svg). The raw and
derived metrics are in [benchmarks/results.json](benchmarks/results.json).

- **Data.** `dev.json` covers the 15 initial languages; `eval.json` covers those
  languages and six unseen languages. Fixtures are synthetic, manually labeled
  examples, not sampled production conversations. Explicitly unbound inputs
  have empty relation annotations. Entity names, units and syntax can recur
  across sets, but the complete input strings and IDs must be distinct. Do not
  add cues or select algorithms based on held-out errors. Unseen means no
  rules were added for those languages; generic structure, Unicode digits and
  shared spellings can still match.
- **Scoring.** A node matches its byte span and kind; a relation matches its
  head span, dependent span, direction and label. Node values are not scored.
  Exact span accuracy is the fraction of documents whose complete set of
  node spans matches, ignoring kinds. Coverage equals relation recall;
  false binding rate is wrong predicted relations divided by all predicted
  relations. Zero denominators are reported as zero, so a parser that never
  binds does not earn 100% precision. Language macros give each language
  equal weight. Abstention counts zero-relation graphs and explicit abstentions.
- **Performance.** Each parser and split runs in its own process. The harness
  warms each input once, takes 30 samples per input in fixed order, reports
  nearest-rank P50/P95/P99, and uses elapsed time for docs/s and decimal MB/s.
  For the 256-character run, each input plus a separator is cycled and cut
  at 256 Unicode scalar values. This can repeat several anchors in one
  input; it is a stress test, not a claim about real traffic. Linux VmHWM
  includes the harness and fixtures. Latency and memory vary by machine and
  load.
- **Size.** The size script links isolated native and Wasm release probes, using
  the crate's release profile. Sources are accounted by file for each candidate,
  including shared graph and parser files. The Golf probe adapts tuple outputs
  to the common graph; its source budget counts only the standalone parser.
  Dictionary sizes measure the union of source-derived cue-literal byte windows
  present in Wasm data segments, including packed strings. Rules compiled into
  instructions, such as state transitions, are part of source and Wasm size,
  not the dictionary estimate. The native delta uses the same input loop
  without parser work as the baseline. Native peak RSS is an independent
  `/usr/bin/time` measurement on the same fixed multilingual 256-character input
  for every probe.
- **Iteration log.** Only dev results feed the optimization table and dev
  frontier. Disabling identifier or script guards and binding by proximity
  are opt-in benchmark experiments, not part of the shipped default. Reported
  precision is measured on these fixtures, not a production guarantee.

### Public test data

```sh
python3 scripts/fetch_ud.py --split dev
cargo run --release --bin ud_eval -- --split dev
# After freezing the parser:
python3 scripts/fetch_ud.py --split test
cargo run --release --bin ud_eval -- --split test
```

Variant F recovered **227 of 9,166** gold quantity and negation edges on
**29,046 official Universal Dependencies v2.16 test sentences** across 21
languages. Its **96.60% precision / 2.48% recall / 4.83% F1** improved on
zero recall but missed the 99% precision target on public test text. UD dev
measured **100% precision / 3.14% recall**. The [public evaluation
report](docs/ud_evaluation.md) explains why the original parser emitted no
edges and how the exact-span projection differs from semantic annotation.

## Final Goal

> How much semantic structure can we reliably extract from arbitrary natural
> language within 1,000 bytes?

At **854 gzipped source bytes**, Golf extracted **4 of 62** gold relations on
the held-out fixtures, without a wrong binding there. It recognizes a small set
of integer count patterns for known entities and classifiers, not arbitrary
language: on dev it found **2 of 44** gold relations and made one false binding.
That is evidence for a small, selective quantity extractor, not a general
parser or a 99% precision guarantee at 1KB.

| Budget / tier | Source gzip | Dev relation P / R | Held-out relation P / R | What the tier adds |
| --- | ---: | ---: | ---: | --- |
| 1KB Golf | 854 B | 66.7% / 4.5% | 100.0% / 6.5% | Fixed integer count patterns, classifiers, simple identifier guard |
| 5KB Tiny | 4,994 B | 89.5% / 38.6% | 93.8% / 24.2% | Unicode numbers, local bounds, explicit negation and price scope |
| 10KB Micro | 9,994 B | 100.0% / 86.4% | 100.0% / 74.2% | Multilingual cues, ranges, comparisons and conditions |
| 50KB Small | 12,300 B | 100.0% / 90.9% | 100.0% / 77.4% | Full SAIC, including the product-length schema pattern and guarded prose bindings |
| 100KB Maximum | 12,748 B | 100.0% / 90.9% | 100.0% / 77.4% | More unit and connector cues; no measured accuracy gain here |

Budgets are ceilings, not padding targets. The guarded prose rules fit Small
and Maximum, not Micro. Default Variant F has Small's relation scores
but its recorded held-out 256-character P95 was **146.05 µs**, above the
100 µs target. On the six additional languages, F's held-out language-macro
recall was only **16.7%**. The experiment supports reliable extraction of
certain known patterns on the fixtures, not broad semantics on unseen text.

## Further reading

- [Architecture](docs/architecture.md): Variants A–F, SAIC, spans, and when the parser abstains.
- [Research](docs/research.md): related work and existing implementations.
- [Brief audit](docs/brief_audit.md): completed sections, latency follow-up and remaining gaps.
- [Agent Inside integration study](docs/integration.md): offline schema-description
  measurements and an opt-in live evaluation protocol. Run the offline table
  with `cargo run --release --bin schema_compress_eval`.
