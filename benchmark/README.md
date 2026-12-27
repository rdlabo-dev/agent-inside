# Performance on τ-bench text-v1

Run all commands from the repository root in a clean checkout after [SDK setup](../CONTRIBUTING.md#build-and-check). The [official runner](https://github.com/sierra-research/tau2-bench/blob/9daa383b5fe51615248e320759c86a9e100ba5fa/docs/running-the-benchmark.md) owns the released frame, policy, simulator, tool execution, evaluator and aggregation. Python 3.12 includes the audioop import required by this revision even for text. Keep the checkout and its dependencies out of the SDK.

```sh
gh repo clone sierra-research/tau2-bench dist/tau -- --filter=blob:none --no-checkout
git -C dist/tau checkout --detach 9daa383b5fe51615248e320759c86a9e100ba5fa
uv sync --project dist/tau --frozen --no-dev --python 3.12
npm run benchmark
```

The default dry run prints the resolved models and task counts without calling a model. Add `-- --official` to preview final verification. Only `--live` starts paid trials.

| Profile | Agent, router and reviewer when enabled | User simulator | Communication judge | Assertion judge |
| --- | --- | --- | --- | --- |
| Development (default) | GPT-6 Luna | GPT-6 Luna | GPT-6 Luna | GPT-6 Luna |
| Final verification (`--official`) | GPT-6 Luna | GPT-5.5 | GPT-5.5 | GPT-5.4 mini |

With an API key, Luna calls use Chat Completions with `reasoning_effort: none` for tool support. The model ID is an alias, so compare targets within the same run. The development worker overrides the pinned assertion model locally. Final verification inherits the released simulator and judges. Keep the profiles separate because the simulator and judges can change the measured outcome. Both profiles use custom agent orchestration.

Each target uses the same simulator settings, single-call tool interface and domain instructions within a profile. The Vercel AI SDK baseline (`vercel-ai-sdk`) calls `generateText` directly with a five-step limit. Agent Inside (`next`) uses its normal five-generation limit, thread and reviews. The τ-bench target (`llm_agent`) uses the stock Python loop and its own stopping rules. For the Node targets, each conversation starts a fresh Node process and each simulator observation returns to the pending tool call. The agent process receives no hidden task data or expected answer.

**Scope** — [custom text agent](https://github.com/sierra-research/tau2-bench/blob/9daa383b5fe51615248e320759c86a9e100ba5fa/docs/leaderboard-submission.md#standard-and-custom-submissions). This is a comparison of orchestration under the official evaluator. It is ineligible for a standard text claim. All tools, including simulated mutations, are requests for observations through read proxies. Only the official synthetic environment executes them. Never connect this adapter to app data or production tools. The benchmark does not test host approval, recovery or authorization. With no SDK actions, answer review never runs. The `--ablation` flag adds `without-tool`, which replaces tool review with a local accept.

To measure routing overhead, compare `agent-only` and `router-agent`. Both disable review with `reviewer: false`. Only `router-agent` calls Luna to classify each user message. All three tiers use the same Luna model, so the comparison measures the cost of classification without switching models. Agent totals include the router. Add `--target next` to compare against tool review.

```sh
npm run benchmark -- --suite pilot --target agent-only --target router-agent --target next
```

## Sign in with ChatGPT (optional)

Add `--chatgpt` to use your ChatGPT plan for OpenAI models across agents, tool reviews, the user simulator and both judges. Other providers keep their own credentials, settings and billing. The current profiles use only OpenAI models, so no API key is required. Targets, suites and model IDs stay the same.

```sh
npm run benchmark -- --chatgpt
npm run benchmark -- --chatgpt --target next --suite pilot --live
npm run benchmark -- --chatgpt --official --suite pilot
```

Open the printed localhost link within five minutes and grant [ChatGPT plan usage](https://developers.openai.com/siwc/token-sharing-open-source). Live calls consume plan allowance or credits. If a requested model is missing from the account catalog, the run stops before trials. There is no automatic fallback to API billing. If the grant expires, stop and rerun to sign in again.

The local relay forwards OpenAI requests, including judge prompts. It holds the OAuth token in memory and saves registration details in `~/.config/agent-inside-benchmark`. Streaming Responses uses namespaced tools and omits model seeds. Results are cached separately in `dist/benchmarks/<profile>/chatgpt/`. Agent USD estimates are unavailable. Run `node --test benchmark/chatgpt.test.mjs` after setup to check routing offline.

## Optional OpenAI Agents SDK

Install the comparison SDK separately. This also enables its offline test in `benchmark/check.py`.

```sh
npm install --prefix dist/agents --ignore-scripts --save-exact @openai/agents@0.25.0 openai@7.80.0
npm run benchmark -- --target vercel-ai-sdk --target openai-agents --target next
```

The opt-in `openai-agents` target uses Chat Completions with an API key or Responses with ChatGPT, five turns per user message, the simulator's original tool schemas and no tracing. Its cache key includes the separate lockfile. Add `--live` only for a paid run.

## Paid comparison

Start with a clean build, a provider spending limit and an explicit key. Both simulator and judge calls incur costs. The default comparison uses Vercel AI SDK, τ-bench and the candidate. Repeat `--target` to select specific harnesses. The first target is the comparison baseline.

| Suite | Tasks per target | Selection |
| --- | ---: | --- |
| `pilot` | 3 | First task per domain in English |
| `quick` (default) | 36 | First two tasks per domain and language, in released order |
| `full` | 900 | All 18 cells, 50 tasks each |

Compare the current checkout with the opt-in `--target next --target read-history` experiment. Only `read-history` passes earlier successful, non-mutating simulator reads to generation and tool review via `ephemeral.previousReads`. It keeps up to 12 KiB of whole observations per conversation, replaces repeated lookups and clears them on errors or non-read calls. Clearing takes effect on the next turn. Generation and review keep the snapshot supplied at the start of the current turn. Every requested lookup still runs. Past observations can become stale and cannot authorize changes. In an exploratory run a cancellation outside the allowed window passed review. Inspect unexpected writes separately from speed and score.

Pilot and quick scores are exploratory. Translations reuse scenarios. Only the full suite can yield an overall score. CI runs offline checks only. Omit `--live` to preview the plan.

```sh
npm run benchmark -- --live --suite pilot
npm run benchmark -- --live --ablation
npm run benchmark -- --live --target vercel-ai-sdk --target next
npm run benchmark -- --live --target llm_agent --refresh
npm run benchmark -- --live --official --suite full
```

To compare against main, run `git fetch origin main` and `git worktree add --detach dist/main origin/main`. Build the SDKs inside `dist/main` using that revision’s setup instructions. Return to the original checkout and use `--target main --target next`.

Keep `dist/benchmarks/<profile>/` private and persistent. The official runner resumes incomplete work and expands pilot to quick. A completed selection reuses recorded trials without model calls. Full runs are separate. Use `--refresh` with a specific target to start a new generation without deleting old results, especially after provider changes behind an alias. Avoid simultaneous runs of the same configuration. The cache separates benchmark, profile, target, adapter and model. Node targets include SDK dependency versions. Only Agent Inside targets include the checkout revision and a digest of the compiled JavaScript and Wasm. Rebuild after changing revisions. The digest identifies the executed build but cannot prove its source revision. When external results exist under different conditions, explicitly request a refresh before paying for replacement trials.

Each comparison links its per-target archives, including the official plan, results and evaluator export. `versions.json` records dependency revisions, the exact fixed agent, simulator and judge settings, and the per-trial seed policy for new runs. The runner forwards its trial seed to the agent and user simulator except for models routed through ChatGPT. `comparison.json` separates overall and requested scores, distinguishes new runs, resumed plans and complete cache hits and records paired changes from the first target. The Python standard agent has no Node usage log. The runner decides how infrastructure errors affect scores. Agent totals include retries and cover reported input, cached input (part of input), output, elapsed agent seconds including startup, and LiteLLM cost estimates in USD. These are separate from scoring and exclude simulator and judge costs. Missing usage, a disconnected harness (even on a successful retry), or incomplete coverage leaves totals null. The message log retains known tokens before a disconnect. A harness that runs out of steps returns an agent stop for official evaluation. Inspect `agent.jsonl` and the provider bill. No automatic submission.

## Offline check

After the pinned setup, exercise worker registration and the retail calculator with scripted responses. This produces no benchmark score.

```sh
INSIDE_TAU_PROFILE=development INSIDE_TAU_TARGET=next PYTHONPATH="$PWD/benchmark" LITELLM_LOCAL_MODEL_COST_MAP=True dist/tau/.venv/bin/python benchmark/check.py
```

See the [independent SDK regression checks](../CONTRIBUTING.md#scripted-regressions) for approval, isolation and recovery.
