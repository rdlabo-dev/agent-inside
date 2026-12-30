# Partial semantics research archive

**The original ranking was withdrawn.** All three finalists relied on extra application declarations. Read the [follow-up and failure cases](evaluation/follow-up/README.md) before interpreting the results. The [historical PR description](evaluation/record.md) also preserves experiments that had no separate report.

Inspect what a small offline parser can recover from a request, a tool definition, its arguments and its result. These prototypes are isolated from the SDK. The offline commands use no model or live service.

**Keeping the original field description beside the value was useful when the definition disappeared.** That operation needs no language analysis. The parser could check a few explicit conditions, but it could not reliably infer which field a person meant. See the [model comparisons and rejected alternatives](evaluation/live.md) and [offline scores](evaluation/README.md).

A separate [oracle study](evaluation/oracle/README.md) supplies resolved intent and field roles to ask **which model calls could be skipped**. It includes a read-only simulation, [decisions on 24 hypotheses](evaluation/oracle/hypotheses.md) and [tests of wrong interpretations](evaluation/oracle/methods.md#what-if-the-interpretation-is-wrong). The parser did not supply those roles.

The [live oracle protocol and experiments](evaluation/live-oracle/README.md) compare clarification, public references, evidence checks and representations across four languages.

The [planning study](evaluation/planning/README.md) tests individual facts and all 65,536 subsets of 16 fact types and asks the model to specify the calculation before seeing the result. See [what failed on changed data](evaluation/planning/failures.md) and [when the first request alone cost more than the full SDK turn](evaluation/planning/sizes.md).

The [combination study](evaluation/synthesis/README.md) compares the three finalists with the SDK on independent Japanese and English tasks. It separates the [external τ²-bench check](evaluation/synthesis/tau/README.md) from selection and reports the risks of answering directly.

## Try it locally

To try just the label control, run `node --test tests/labels.mjs` with Node.js 22 or 24. It accepts flat JSON that the app has already verified and disclosed. The test checks that the same field name can have a different unit on another tool.

To try the oracle without a Rust build, run `node --test tests/oracle.mjs`. Recompute the main comparisons with `node evaluation/oracle/summarize.mjs`.

With Node.js 22 or 24, Rust 1.100.1 and its `wasm32-unknown-unknown` target installed, run these commands in this directory. No credentials, external crates or npm packages are required.

```sh
node build.mjs
node demo.mjs
node evaluation/run.mjs
node evaluation/measure.mjs
```

The build runs the Rust test, compiles offline in a temporary directory, checks the size and Wasm imports, writes `dist/partial.wasm` and runs the JS tests. Pass `--json` to the demo for the full graphs.

The example keeps “find a seat” separate from “do not reserve yet”. It leaves the relationship between guests and capacity unknown. For a length of 120 cm it reports `match` for 1.2 m, `conflict` for 120 m, and no decision about width.

The [roll tests](tests/graph.mjs) use the two rows from [#596](https://github.com/rdlabo-dev/agent-inside/issues/596). Given “Length at least 120 cm”, the same five numbers select HM15, HM39 and HM81 in cm, and only HM39 in mm. The original request for one continuous piece of cord leaves the field and comparison implicit. The matcher abstains.

## Size and latency

| Build                       |   Wasm |     JS | Uncompressed bytes |
| --------------------------- | -----: | -----: | -----------------: |
| `node build.mjs`            | 82,016 | 17,417 |             99,433 |
| `node build.mjs --optimize` | 72,993 | 17,417 |             90,410 |

The optional smaller build needs Binaryen 132's `wasm-opt` on PATH. The 100,000-byte budget includes the Wasm tables and all unminified JS used for parsing and matching (16,724 bytes), plus the independent [label control](evaluation/labels.mjs) (693 bytes). It measures delivery size. Linear memory and startup are separate costs.

On an Apple M2 Pro with Node.js 24.24.0, the optimized build took 67.08 µs in Japanese, 37.13 µs in English, 39.29 µs in Spanish and 64.71 µs in Chinese at the median. [The microbenchmark](evaluation/measure.mjs) times graph extraction on one repeated 256-code-point sample per language, with 300 warmups and 3,000 timed iterations. It excludes schema registration, matching and inference.

## Inspect the evidence

- `createParser(bytes)` accepts a trusted local binary or compiled module. `text(text, context)` parses selected patterns in Japanese, English, Spanish and Chinese. UTF-8 offsets refer to the original text, with the end excluded. Partial recognition can miss an entire clause.
- `register(tool, version)` prepares separate graphs for the description and each schema once. Pass only the visible subset of a trusted tool definition. The experiment reads selected JSON Schema keywords and simple local references. It cannot validate a schema or cover arbitrary unions.
- `observe(registeredSchema, json, context)` ties authorized JSON values to declared fields and retains row-specific JSON Pointer paths. Keep the returned graphs with the same parser instance. Supply the turn, call and schema identities in the context when comparing records.
- `match(text, observedGraph)` tries one explicit unit-bearing condition or clock time. The tool supplies role terms. The result concerns one fact and has no authority over the whole answer. Ambiguity, arrays, mismatched roles and unsupported input can produce `undefined`. Leave unresolved facts to the existing application workflow.

Evidence levels identify the basis for an inference. They are uncalibrated. A matched number can coexist with an unsupported claim, an unrecognized correction or a different scope such as a subtotal. On a separate multilingual test the matcher abstained on all 192 examples. Keep it in offline diagnostics. The host owns field disclosure, schema validation, permissions, approvals and verification of actual effects.
