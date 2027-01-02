# Size gate and reproducibility

## What the two SDKs measure

At 707d361d the [turn core](../../../runtime/src/lib.rs) checks UTF-8 question bytes above 16,384 or request bytes above 65,536 before checking the token budget. Equality passes. A question over the cap disables omissions. The raw evidence body and thread history have their own limits. Only local request_size triggers this experiment. Token exhaustion alone gets no extra attempt.

[TypeScript](../../../sdk/typescript/core/src/runtime.ts) prepares the [model options](../../../sdk/typescript/core/src/provider.ts), narrows the catalog and applies shorter replacements after the plugin. The SDK measures serialized prompt, tools and optional answer format. The binary attachment body, streaming controls and the OpenAI Responses envelope are outside that count. The optional annotations are separately fit-checked. Rebuilding reapplies the saved selection without rerunning hooks. The shared compact flag removes both the enhanced system hint and read descriptions. However attach_output_hints runs only for AnswerOnly and visible tools are then empty. No reachable competing tool hint was found. Rust chooses hintedGenerate, previousReads, then outputSchema. The shared flag alone does not demonstrate a discrepancy.

[Python](../../../sdk/python/agent_inside/_agent.py) checks the actual [chat adapter payload](../../../sdk/python/agent_inside/providers.py) including model and stream options. Optional context and alternate histories can be retried before [one omission](../../../sdk/python/agent_inside/_limits.py) at a time. Answer-only clears tools here too. Unadapted custom models use a different size check and do not receive this compression experiment. Binary uploads are outside the measured payload. Python OpenAI streaming added 54 bytes on these fixtures. The TypeScript gate did not change with streaming. Wire byte size after an SDK can exceed its local gate. Keep these measurements separate.

The [patch generator](patch.py) uses one Rust normalizer and the [existing E renderer](../renderer.rs) through wasm-bindgen and PyO3. Only the annotated description changes. A is the original build. B tries once at output omission. C also tries with previous reads intact, restores full after failure, and may retry at output omission. A failing candidate cannot recursively invoke compression. At 67,736 bytes C tried 65,734, restored full without history at 67,480, then sent 65,478. At 65,781 the full request fit after read removal at 65,525. See [extra traces](results/extra.json).

Original serialized schemas remain in the TS outputs map and Python tool specs for record_schema. Existing omission semantics still apply on total hint removal. A later answer-only hint can legitimately include the original schema when the verbatim record matches. No E string is used as an authoritative definition. Existing read conflict, ownership, validation, final schema, MCP and persistence code is unchanged. The Rust tests include conflicting and reordered definitions. No end-to-end MCP regression suite was run against the disposable binaries.

## Conversion boundary and safety

- Strings, numbers, integers, booleans, objects with declared properties, arrays, optional parents and leaves, and a two-way anyOf with plain null are eligible. Quoted names, nullable arrays and nested paths follow E. Rust sorts object keys. Description text survives, while its field order can differ. Explicit additionalProperties false loses its closure marker. An omitted additionalProperties keyword conveys no explicit closure guarantee. E is an explanatory hint.
- Other unions including discriminated objects, oneOf, allOf, references, recursive definitions, dictionary schemas, enum, const, format, bounds, patterns, unknown keywords, multiline documentation, ambiguous array-item descriptions, depth over 24 or input above 65,536 bytes keep full JSON until the normal omission. Metadata including titles can reduce Python eligibility. The parser rejects unsupported shapes. It is not a general JSON Schema validator. A path result must be shorter after string escaping. The [grid](results/boundary-tests.csv) includes 96 eligible but non-saving tool attempts per candidate. Classification of unsupported keywords in the table is specific to the generated grammar.
- The initial TS prototype reprobed output converters. A deliberately nonrepeatable converter exposed [a regression](results/initial/guards.json) after collection. The [hardened version](results/guards.json) uses the captured original output and discards failed preparations. It retained permission rejection, hidden tools, invalid-output errors, omission of unconstrained definitions and bounded retries. The original finding remains archived. [Offline replay](results/replay.json) reissued all 240 model bodies from 107 trials through the hardened builds with recorded proposals and terminal answers. Body objects, local byte checks and hashes, executed calls and scores matched. Replay checks compatibility only. The original live trials remain the sole model evidence.
- [Scripted switches](results/extra.json) cover full to E to none to E to full across repeat calls using active tool selection. [Other switches](results/transitions.json) alternate full and compressed twice. Hooks ran once per model step. Cancellation, hidden tools, previous turns of two lengths and token exhaustion are separate checks. Actual model traffic stayed in one notation per trial. No causal estimate of cache loss, confusion or latency due to switching follows.
- [Python and TypeScript](results/sdk-parity.csv) use 113 shared inputs per mode, plus adapter-local checks at 65,535/65,536/65,537 and a 66,000-byte prior-read case. With Python's serialization the same 65,537-byte TS example measured 64,889 bytes in non-streaming chat. Python kept full. Some full JSON strings differ in key ordering. Comparing parsed full objects or literal E strings gives 111/113 matching final hint vectors in A and B and 110/113 in C, including matching stops. All differences align with differing initial byte counts near the gate. The Python fixture uses WithJsonSchema to isolate adapter behavior. Python production type inference, Google payloads, all plugin combinations and live streaming were not separately benchmarked.

## Measurement

Synthetic rows cross seven tool counts with 12 correlated shape and language profiles. They cover mixed schemas and shared paths without estimating independent feature effects. The padded panel uses ASCII padding in a tool description and keeps the question fixed. [Provider estimates](results/estimates.csv) count serialized model options via o200k_base, including the synthetic padding. The SDK gates use bytes. O1 changes every eligible saving tool. O4 sorts by lost closed-object markers then savings. All field names remain. Oracle numbers cover feasible first candidate attempts only. Native report schemas in the constructed workload are generated fixtures, separate from the adapted [stock example](../../../examples/typescript/serverless-nestjs/src/assistant/inventory.module.ts). The 50 reporting tools share a financial schema. Their repetition and deliberately similar order services limit generalization.

The real run used the repository relay with aliases gpt-6-luna and gpt-6.1-terra on January 2 UTC 2027. Explicit low reasoning and disabled strict provider validation follow the previous benchmark. SDK validation remains active. Jobs use the stored SDK default step policy, rotating order, no seed, at most four concurrent requests. No transport retries occurred. Output success requires the fixed answer and actual required calls. Zero-call success is allowed for the previous fee. Extra counts successful reads beyond required names, including rechecks. Argument validity is valid executed IDs divided by proposed calls. Shape and type flags check only observable ID mismatches. Invalid IDs, missing evidence and wrong final strings have distinct labels. Inferences about reasoning are excluded. Raw JSONL contains per-call Responses bodies before relay translation, usage, proposals and normalized SDK preflight traces. No access tokens or transport headers are stored.

[Bootstrap](analyze.py) uses 10,000 paired resamples, preserving repetitions within questions or templates, with percentile intervals and no multiplicity adjustment. Treat these as exploratory. Candidate ties often share trials. Repetition disagreement is descriptive. No population accuracy is inferred. The mean wall time includes dispatch pacing. Cached and reasoning tokens are subsets. Total per success includes failures. Scenario wall time extrapolates observed latency while one_check_ms models one local pressure check, without an assumed ordinary penalty. Zero exposure benefit is assumed for unexposed tasks.

[Build costs](results/implementation-cost.csv) use rustc 1.101.0, wasm-bindgen 0.2.105, wasm-opt 134 and the release script through core compilation, gzip level 9, npm pack and a macOS arm64 ABI3 wheel. Both added 183 Rust lines including bindings and the reused renderer, 14 net TS lines and 14 net Python lines with no new product dependencies. Net package bytes were +5,097/+5,099 npm and +5,382/+5,386 wheel for B/C. Archive metadata may vary. Local medians include agent creation and a scripted SDK call on 32 tools, 15 warmups and 61 trials per process without tracing. Peak KiB is whole Node process RSS. This cannot isolate allocations or resolve small normal-path overhead. Tracing is enabled in the live benchmark and can add latency. Raw measurements before hardening are in [initial](results/initial).

## Reproduce

Use a clean disposable checkout at this PR head with the repository build tools and dependencies installed. The build replaces generated SDK outputs and temporarily writes the six source files listed by patch.py. Run only in that disposable checkout. Use Node 22.23.3, Python 3.12 with maturin, Pydantic, numpy and tiktoken. Cache Rust dependencies and the tokenizer first. From this directory the archived results need no paid calls.

```sh
node frequency.mjs
python summarize.py
python analyze.py
node live.mjs pilot
node live.mjs main
node live.mjs terra
```

To rebuild and test locally, put the repository virtual environment on PATH. The trace hook observes compiled request byte reads. Full option dumps stay in ignored dist and feed the estimates only.

```sh
bash build.sh
bash verify.sh
node --import ./estimates.mjs offline.mjs
node --import ./estimates.mjs study.mjs
gzip -dc results/raw/catalog.json.gz | cmp - results/raw/catalog.json
node checks.mjs
node extra.mjs
node guards.mjs
bash parity.sh
python estimates.py
node replay.mjs
bash perf.sh
python summarize.py
python analyze.py
```

The original plans hash the [measured sources](results/raw/measured-source.json.gz) and compressed catalog. For new live data use a separate checkout, move results aside and recreate results/raw. Rebuild, run study.mjs and gzip its catalog.json. For each stage in order run `node live.mjs pilot --freeze` then `node live.mjs pilot --live`, replacing pilot with main then terra. The optional RELAY variable points to an existing compatible session module. Otherwise use the repository login. Stop on quota errors. Restart the same stage to resume from complete rows. Compress completed JSONL files with gzip before analysis. Never append to an archive. Keep the three plans and raw logs together. Regenerate implementation-cost.csv with perf.sh before scenario analysis.
