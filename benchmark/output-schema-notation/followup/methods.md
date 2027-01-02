# Measurement and replication

Start in benchmark/output-schema-notation/followup. The original results are inputs only. The base commit is c4dae04e. No product or schema validation code changes. Node 22.23.3, Python 3.12, numpy 2.3.5 and tiktoken 0.12.0 were used on macOS. o200k_base is a proxy for definition text. Provider usage is authoritative for total logical usage. Do not add cached input or reasoning again. Plan pricing was unavailable.

## Read the data

- [Metadata](results/metadata.json) records stage boundaries in UTC, measured digests and digests after a lint-only change to the hash helper. The ordered queues and job records were verified unchanged. Pilot ran first and only checked plumbing. The 28 attempts used 43,354 tokens. No candidates, scores or tasks were revised from pilot outcomes.
- [Main](results/main.jsonl.gz) and [replication](results/repeat.jsonl.gz) contain one row per physical run with every outgoing Responses body before the ChatGPT relay, proposal, observed call, usage and final result. Requests use the same low effort, SDK, tool inputs and returns throughout. The relay applies the common namespace and omits provider seeds. The study cannot observe provider-side processing. Four workers maximum. No transport retries occurred in these two custom runs. The three phases have separate [pilot](results/pilot.json), [main](results/main.json) and [replication](results/repeat.json) schedules. An identical question, repetition, model, exposure schedule and hint vector share one ID. Never sum overlapping estimands. A run can appear under several arm names or in several phase slices.
- Join the [logical trial index](results/trials.csv) on stage and id. The phase column distinguishes contrasts. Find the source task by key in [the original fixtures](../results/tasks.json.gz) or [the similarity generator](design.mjs). Use [summary](results/summary.csv), [tokens](results/tokens.csv), [distribution](results/distribution.csv) and [leave-one-out](results/leave-one-out.csv). Static hint cost is potential text before timing gates. Definition counts include all serialized tools. P2 has zero hints at the first request. Results retain invalid executions, early answers and all failures.
- [Current and F](agent.mjs) use the same compact schema object at the SDK boundary. Every job checks the original SDK suffix before replacement. [Offline checks](checks.mjs) exercised Current and F through the SDK across all fixture settings. G uses the identical object with two-space indentation. The [Google ADK](https://github.com/google/adk-python/blob/main/src/google/adk/utils/_schema_utils.py) and [Pydantic AI](https://github.com/pydantic/pydantic-ai/blob/main/pydantic_ai_slim/pydantic_ai/models/__init__.py) implementations informed formatting only. No provider-specific policies, prompts, truncation or loops were imported. Historical uses intermediate paths, commas and em dashes as in #632. The original historical comparison had a narrower grammar and only changed pre-selection descriptions. Here the same form also governs tool-free read hints. The original study of 3,400 trials left that last channel unchanged. A matched new run is therefore a reproducibility check with a small protocol difference.
- None removes both channels. Tool calls and observed JSON remain visible. P1 shows E on request one, even if it produces no tool. P2 waits for an execution. A failed execution also counts. Fixed replay inserts the exact validated source call using a synthetic response at step one. That step is excluded from usage, success still requires independent downstream execution and real model output. Repeated proposals after the seed are counted among live calls only. All first bodies in a matched block were checked after removing suffixes, including fixed results. The answer oracle never reaches the model.
- First choice follows the original required-name metric, including abstention on missing IDs. A required dependent tool can still be premature. The diagnostic ready_choice excludes this specific order error and first_execution tests the first actual call with a valid ID. Neither changes success. Structure and type signals are conservative argument and state checks. No hidden reasoning is inferred. A different tool alone provides no proof. Repeated proposals count by name. For interchangeable L5 sources, the original strict score and exclusive-target extra count remain diagnostic only.
- The original 22 kinds include 14 generated business templates and eight pre-existing categories. Ordered lists must preserve order. There is no unordered set to relax. Exact matching already trims outer whitespace. Auxiliary scoring removes spaces after commas in group 4 and accepts equivalent integer notation on explicit quantitative tasks while preserving leading zeros. Oracle ties resolve alphabetically. The catalog key includes ordered names, descriptions, schemas and input types. The geometry rule uses only pre-call definitions.
- Factor labels A, O, T in [contrasts](results/contrasts.csv) mean array, optional and type. Effects are high minus low, averaged over remaining dimensions. Higher orders are differences of differences. Flags operate on the original normalized tree. H, I and K omit dimensions on the measured identifier-only paths. The non-nullable factorial keeps descriptions fixed. Typed I in supplementary panels retains nullability. The separate noNull arm removes only nullability. Groups in [interactions](results/interactions.csv) use difference in AI gains. Similarity pairs retain both name settings in a question cluster. For L5 a choice metric is undefined. The level 5 outcome has a different rubric.
- Cluster and kind columns give question and template intervals in that order. Success and choice contrasts use percentage points. The interval columns ending in adj_lo and adj_hi use the within-family multiplicity in each row. Subgroups are exploratory. The ni flags implement the predeclared lower-bound screen for the second arm relative to the first. Tiny samples, few templates, boundary rates and shared trial aliases can make empirical bootstrap intervals overconfident. Treat such flags as screening only. pairs_2 and pairs_5 approximate total independent pairs at a true difference of zero using observed discordance times the squared sum of adjusted critical and 80% power quantiles divided by squared margin. Subtract observed pairs for nominal additional needs. Additional repetitions on existing templates cannot substitute for new questions.

## Run offline

After [workspace setup](../../../CONTRIBUTING.md#build-and-check), use a Python environment with numpy and tiktoken and cache the encoding for offline use.

```sh
node checks.mjs
python offline.py
node audit.mjs pilot main repeat
python -m unittest analysis_test
python stats.py
python analysis.py
python interactions.py
python metrics.py
```

For fresh custom inference, work in a separate checkout. Move the existing follow-up results directory aside, create a new empty results directory and rerun checks.mjs and offline.py. Freeze each stage before collection. Start with pilot, inspect it, then proceed to main and repeat. The default relay opens the repository sign-in flow. RELAY can point to an existing compatible local session module. Only live mode consumes plan allowance. Keep one writer. Restart the live command after an interruption. Completed failures are retained. Never append to compressed logs.

```sh
node run.mjs pilot --freeze
node run.mjs pilot --live
node run.mjs main --freeze
node run.mjs main --live
node run.mjs repeat --freeze
node run.mjs repeat --live
```

## Rebuild the tau catalog and probes

Use the [pinned environment](../../README.md) at 9daa383b5fe51615248e320759c86a9e100ba5fa. From the repository root run the following. The last command uses plan allowance. A fresh output directory avoids sharing official caches with other work.

```sh
lab=benchmark/output-schema-notation/followup
PYTHONPATH="$PWD/benchmark" LITELLM_LOCAL_MODEL_COST_MAP=True dist/tau/.venv/bin/python "$lab/tau/source.py"
sh "$lab/tau/go.sh" dist/notation-633/source.json
sh "$lab/tau/go.sh" dist/notation-633/source.json --live
```

Back in the follow-up directory use the installed Python SDK for parity and the analysis interpreter for the other commands. The size probe needs the repository Wasm toolchain and offline Cargo cache.

```sh
python tau/unions.py ../../../dist/notation-633/source.json
../../../.venv/bin/python parity.py ../../../dist/notation-633/source.json
python measure.py ../../../dist/notation-633/source.json
python tau/export.py ../../../dist/notation-633
```

[Source extraction](tau/source.py) uses Tool.returns, Pydantic models and explicit specification mappings for eight tools, including JSON-encoded strings. It never executes a task for schema inference. The outputs matched the existing local inventory. [Projections](tau/unions.py) cover this pinned grammar only. U2 annotations include defaults, formats and integer types. Encoded is a notation for JSON text. U3 uses branch labels and nested literals where a flat path would lose structure. U4 factors identical lines only. Success and error are headings, never invented fields. U5 loses the error branch. For new recursive, unresolved or unsupported shapes keep the original schema. These renderers are descriptions, never replacement validators.

[Size measurements](results/size.csv) include the existing build pipeline, a common baseline and disposable copies removed after each probe. Rust 1.101.0 and wasm-bindgen 0.2.105. The probes measure the Rust renderer on ordered normalized input, or ordered property pairs in U2. Their measured delta excludes the binding-side transformation. Source lines count the entire specialization source, including dead code removed during compilation. Conversion time is median per definition over 25 passes with Wasm loaded. Retained JS heap estimates use 15 sets of strings and forced GC, excluding peak native/Wasm memory. No new runtime dependencies. The Python adapter and Node serialization were checked with the same definitions, not independently inferred application schemas.

## Review checks on the original archive

The review raised plain-log Unicode separators, numeric ID representations, incomplete logs and reports, multiline nullable descriptions and schemas outside the tau envelope. The original files remain frozen. We verified the prior CSV and gzip IDs against the 3,400-slot plan. All arms have complete coverage. No proposal in the original main log or the new main and repeat logs used a decimal or exponent to express an integer ID. The measured nullable descriptions are single-line and every tau schema has a success/error envelope. No published count changed. Follow-up analysis uses physical UTF-8 lines, rejects incomplete or duplicate collections before reporting and treats integer and floating JSON numbers as the same type while keeping Boolean and string IDs distinct. The original partial-report and out-of-grammar paths are outside this follow-up.
