# How much of a quantity can a tiny parser recover?

**[Confidence and abstention](CONFIDENCE.md)**. Stage 22 reaches 99.54% precision and 52.56% recall on 11 new development sets. German accounts for 71% of eligible links. Excluding it gives 97.60% and 33.89%. See [stage 20](FOLLOWUP.md) and [stage 18](MULTILINGUAL.md) for earlier comparisons. The original results below describe c45e303.

This isolated experiment emits directed relations between slices of the original UTF-8 text. It accepts mixed scripts without a language flag. No network, learned weights, domain dictionary, SDK dependency or heap allocation is required by the parser. It knows a few counters, units and grammatical markers. It cannot infer arbitrary syntax.

**Decision: keep this out of the runtime.** The primary candidate recovered 219 of 2,705 numeric attachments with 19 false links. It missed the 99% precision target and its correct links concentrated in a few languages. The code fits the 100,000 byte ceiling. A 738 byte compressed Rust function is not a 738 byte executable.

## Try it offline

From this directory on Linux with Rust 1.93.0:

```sh
cargo test
cargo build --release
printf '17匹のかえると3羽の鳥\nOrder #17\n' | target/release/semantic-golf 15
```

Each output line contains space-separated records `kind,start,end,head_start,head_end` using half-open byte ranges. A blank line is abstention. For the first input, 17 points to かえる, 匹 points to 17, 3 points to 鳥 and 羽 points to 3. The second input has no records. A number self-loop marks a node, never a scored edge. Unknown relations are absent. Independent links may share endpoints. No extracted span grants authority to perform an action.

## Reproduce

Measured with rustc 1.93.0, Node 24, Python 3.12, GNU gzip -9n, x86_64 Linux on AMD EPYC 9V74. The compiler target and evaluation corpus require a one-time download. Review the licenses in each [UD treebank](https://universaldependencies.org/download.html) before use. Keep the data local. The checked manifest pins exact r2.18 inputs. Runtime artifacts contain none of those files.

```sh
rustup target add wasm32-unknown-unknown
bash build.sh
python3 fetch.py dev
python3 fetch.py test
python3 score.py dev > target/dev.json
python3 score.py test > target/test.json
python3 challenge.py > target/challenge.json
python3 report.py > target/scores.csv
diff scores.csv target/scores.csv
python3 audit.py > target/audit.csv
python3 perf.py > target/perf.csv
python3 study.py > target/prompts.jsonl
```

To compare another implementation, run `python3 score.py test /path/to/local-adapter [args...]`. The adapter reads one UTF-8 sentence per line and emits the format above. Map quantities from numeral to target. Do not pass gold heads, language names or token boundaries. This mode was checked against the frozen stage 15 results. Use identical inputs, scalar offsets converted to bytes, and disclose preprocessing. After seeing test results, use a new holdout for new candidates.

## Size and speed

|Artifact, all constants inline|Golf|Full including ablations|
|---|---:|---:|
|Rust parser bytes / gzip|1703 / 738|10850 / 2768|
|Source including measurement ABI / gzip|2833 / 1254|11980 / 3261|
|Wasm / gzip|6572 / 3115|21867 / 10106|
|Linux shared object / gzip|10720 / 5556|26656 / 14585|
|Native file growth over empty ABI|5960|21896|

The reproducible source stream concatenates the files in build.sh order. Golf uses src/golf.rs alone. The Rust standard core provides Unicode operations. Linked code counts toward Wasm. The measurement ABI includes UTF-8 validation, a 64 KiB input buffer in linear memory and an imported emit callback. It excludes the CLI, host and test harness. Use one caller without reentry. The empty ABI is 1036 bytes of Wasm or 4760 bytes of ELF. The probe is for measurement only.

|Gzip budget|Parser source|Wasm|
|---|---|---|
|1,000|Golf|neither|
|5,000|both|Golf|
|10,000|both|Golf|
|50,000 / 100,000|both|both|

Only two packages were built. These are measured points, not optimality claims. The full binary misses 10 KB compressed by 106 bytes. Stages share code, so comparing them as separate file sizes would be misleading.

Native latency in microseconds on the same repeated 256-scalar mixed input. Each block below is about 5 µs of p95. See [perf.csv](perf.csv) for nanoseconds, throughput, emit counts including warmup, and sampled process peak RSS. Stage 255 is the timer control.

```text
             p50     p95     p99
Golf         6.2     7.2    31.5  ██
14          34.7    57.0   179.9  ███████████
15          39.5   176.6   681.8  ███████████████████████████████████
16          39.9   116.3   259.2  ███████████████████████
```

500 warmups, 10,000 timed calls, count-only callback, no I/O. /proc sampling includes the driver and is noisy. In an earlier busy-poll measurement stage 15 p95 was 57.8 µs. The slower run with periodic sampling is reported here. This shared host does not establish a stable sub-100 µs p95. No model latency is included.

## Scoring and findings

Parser and primary comparison frozen in commit 382beb6c before evaluating test. Development uses 14 languages. Test adds Indonesian, Swedish and Thai. Keep all sentences with a decimal-only token, including negatives. Reconstruct text from integer-ID FORM fields and SpaceAfter=No. Expanded multiword tokens and default spacing can differ from natural input. Gold is decimal-only nummod including subtypes. Require both exact spans and direction for quantity. Other relations are outside this projection. Nodes are distinct endpoints. Exact means the whole projected sentence edge set matches, including empty pairs. Coverage = covered/sentences, abstention = 1 - coverage, false binding fraction = 1 - precision when defined. Macro F1 averages languages with undefined F1 counted as zero, including Turkish with one eligible sentence and no gold links.

|Test, 3577 sentences|Correct / emitted|Precision|Recall|F1|Macro F1|
|---|---:|---:|---:|---:|---:|
|Golf 1|185/253|73.12|6.84|12.51|11.19|
|14|225/254|88.58|8.32|15.21|11.75|
|15 primary|219/238|92.02|8.10|14.88|11.59|
|16 strict|41/47|87.23|1.52|2.98|3.37|

Stage 15 emitted quantity links in 204 sentences (5.70%). Spanish accounted for 149 of 219 correct links. English contributed 22, French 13, Portuguese 34, Indonesian 1. The plural suffix rule generalizes poorly. Japanese had zero matches in two attempts. A separate post-hoc [audit](audit.csv) found 71 Japanese unit spans matching UD heads among 124 emitted unit links. Those links do not establish the semantic target and earn no extra points.

The [25 visible diagnostics](challenge.py) check all labeled relations including exclusions by absence. Stage 15 recovered 25/38 with no false edges on those examples. This is a smoke test. It misses negation, conditions, ranges, modifiers and several scopes. It can bind a whole clause as a noun or mistake a plural-looking word for an entity. Never infer affirmative intent from a missing negative edge.

### Development history

[All per-language results and regressions](scores.csv). Each row below shows precision and recall percentages. Rules were designed on dev. Stage 1 is an independent implementation. Others share a forward scanner and switch candidate policies.

|Stage|Change|P|R|
|---|---|---:|---:|
|0|Digits only|—|0|
|1|Compact counters and ASCII suffix|70.29|10.97|
|2|Unicode ranges and adjacent word|31.13|44.56|
|3|Recognize units first|30.72|43.60|
|4|Skip identifier prefixes|30.94|43.60|
|5|Compose counter → number → target, bounds and labels|30.90|43.60|
|6|Minimum word byte length|36.49|39.79|
|7|Plural s or en|68.97|16.02|
|8|Plural s|70.82|14.59|
|9|ASCII plural|71.34|10.97|
|10|Lowercase plural|70.98|14.36|
|11|Clause boundary|72.14|4.64|
|12|Return to 8, suppress numeric fragments, add description links|84.99|14.55|
|13|Exclude scale words|87.39|13.68|
|14|Length, case and digit limits|91.14|11.34|
|15|Suppress currency, coordination and ambiguous rank|94.92|11.15|
|16|Require ASCII and a boundary|98.08|2.34|

The strict filter lost precision and recall on test. No candidate met the precision gate. Favor small explicit links for further study. A fresh semantic benchmark should distinguish numeral-to-counter, numeral-to-entity and negation scope before increasing the rule budget.

## Post-read study

The existing [description study](../../benchmark/tool-descriptions/README.md) changes information before a call. Here the result object stays identical across five variants after a read. study.py creates 40 offline requests from eight synthetic examples. Original, hand-written phrase, semantic, field-name diff and no description share one question. Conservative transformations require an explicit unit and known grammar. Per-person tax qualifiers and unfamiliar text fall back unchanged. The generator is experimental and outside the measured parser.

For an authorized live trial, randomize order, keep provider, model, sampling and system prompt fixed, send only question/result/hint, and blind-review subject, unit, scope, amount and unsupported statements against the original. Record one JSON line per case and variant with case, variant, correct (0/1), input_tokens, output_tokens and elapsed_ms. Run `python3 study.py results.jsonl` per complete replicate. Compare accuracy, both token counts, their sum and wall time. Never shorten the answer or edit tool values. No paid calls were made. No token savings are claimed.

Keep compression, candidate ranking, routing and argument checks offline until paired trials show a benefit. Preserve original evidence, approval checks and access controls. No SDK or runtime consumes this crate.

## Design references

- [Philleo-993](https://github.com/jphilleo/mnist-golf-1000/blob/main/EVALUATION.md) separates source compression from runtime cost. Its Python and PyTorch setup differs from ours.
- [Abney](https://doi.org/10.1017/S1351324997001599) and [FASTUS](https://arxiv.org/abs/cmp-lg/9705013) motivate bounded local composition. We use a single pass over digit runs plus local rules and a separate description scan. No full grammar or recursive search.
- [UD](https://universaldependencies.org/u/dep/) provides testable syntactic labels. [UCCA](https://aclanthology.org/S19-2001/) motivates partial semantic units. We do not implement either full representation.
- [Duckling](https://github.com/facebook/duckling) supports composable locale rules. [Recognizers-Text](https://github.com/microsoft/Recognizers-Text) covers entities. Neither was embedded or timed here. [BudouX](https://github.com/google/budoux) and [Litsea](https://docs.rs/litsea/) use trained segmentation models outside the default constraints. [Unicode boundaries](https://www.unicode.org/reports/tr29/) alone cannot resolve word boundaries across all scripts. No third-party parser code or dictionaries were copied.
