"""Compare harnesses on text-v1 with either Luna or the released simulator and judges."""

import atexit
import hashlib
import json
import os
import random
import subprocess
from argparse import ArgumentParser
from datetime import UTC, datetime
from pathlib import Path

from bridge import AGENT_ARGS, LUNA_ARGS, MODEL, Harness, node_model_args, openai_model
from tau2.config import DEFAULT_BENCHMARK_WORKERS, DEFAULT_LLM_NL_ASSERTIONS, DEFAULT_LLM_NL_ASSERTIONS_ARGS
from tau2.data_model.simulation import TextRunConfig
from tau2.metrics.benchmark import export_submission
from tau2.registry import registry
from tau2.runner.presets import BenchmarkRequest, ExecutionSettings, execute_plan, resolve_benchmark

SDK_TARGETS = ("next", "without-tool", "main", "read-history", "agent-only", "router-agent")
TARGETS = ("vercel-ai-sdk", "llm_agent", *SDK_TARGETS, "openai-agents")


def target_name(target):
    return {"vercel-ai-sdk": "Vercel AI SDK", "llm_agent": "τ-bench", "openai-agents": "OpenAI Agents SDK"}.get(
        target, target
    )


def git(path, *args):
    return subprocess.check_output(["git", "-C", path, *args], text=True).strip()


def build_digest(dist):
    # Include the actual executable files, even when an ignored build predates HEAD.
    digest = hashlib.sha256()
    for file in sorted(dist.rglob("*")):
        if file.suffix in (".js", ".wasm") and file.is_file():
            digest.update(file.relative_to(dist).as_posix().encode() + b"\0")
            digest.update(hashlib.sha256(file.read_bytes()).digest())
    return digest.hexdigest()


def conditions(target, profile, live):
    identity = {
        "benchmark": git("dist/tau", "rev-parse", "HEAD"),
        "profile": profile,
        "target": target,
        "model": MODEL,
        "adapter": git(
            ".",
            "ls-tree",
            "HEAD",
            "benchmark/bridge.py",
            "benchmark/run.py",
            "benchmark/sitecustomize.py",
            "benchmark/run.sh",
        ),
    }
    if target != "llm_agent":
        identity["node"] = git(".", "ls-tree", "HEAD", "benchmark/agent.mjs")
        lock = json.loads(Path("package-lock.json").read_text())["packages"]
        identity["dependencies"] = {
            name: pkg["version"]
            for name, pkg in lock.items()
            if name.startswith("node_modules/@ai-sdk/") or name in ("node_modules/ai", "node_modules/zod")
        }
    if target == "openai-agents":
        lockfile = Path("dist/agents/package-lock.json")
        if not lockfile.is_file():
            raise SystemExit("Install the optional OpenAI Agents SDK per benchmark/README.md")
        identity["agents"] = git(".", "ls-tree", "HEAD", "benchmark/openai.mjs")
        identity["agents_lock"] = hashlib.sha256(lockfile.read_bytes()).hexdigest()
    if target in SDK_TARGETS:
        path = Path("dist/main" if target == "main" else ".")
        if live and (
            not (path / ".git").exists()
            or git(path, "status", "--porcelain")
            or not (path / "sdk/typescript/core/dist/index.js").is_file()
        ):
            raise SystemExit(f"Build a clean checkout at {path} first")
        revision = git(".", "rev-parse", "origin/main" if target == "main" else "HEAD")
        if live and git(path, "rev-parse", "HEAD") != revision:
            raise SystemExit("Build dist/main from origin/main")
        identity["revision"] = revision
        identity["build_sha256"] = build_digest(path / "sdk/typescript/core/dist")
    return identity


def run_folder(root, target, identity, refresh, live):
    # Let the official runner resume a partial run. Refresh starts a new generation.
    key = hashlib.sha256(json.dumps(identity, sort_keys=True).encode()).hexdigest()
    path = root / target / key
    previous = sorted(path.glob("*/benchmark-plan.json"))
    if previous and not refresh:
        return previous[-1].parent
    if live and not refresh and target in ("llm_agent", "openai-agents", "vercel-ai-sdk"):
        if any(path.parent.glob("*/*/benchmark-plan.json")):
            raise SystemExit(f"{target} conditions changed. Use --refresh to pay for a new run.")
    return path / datetime.now(UTC).strftime("%Y%m%dT%H%M%S%fZ")


def trial_seeds(config):
    if config.seed is None:
        return None
    generator = random.Random(config.seed)
    return [generator.randint(0, 1000000) for _ in range(config.num_trials)]


def evaluation_settings(config, suite, workers, official, target):
    agent_args = config.llm_args_agent if target == "llm_agent" else node_model_args(config.llm_args_agent)
    return {
        "suite": suite,
        "workers": workers,
        "agent": {"model": config.llm_agent, "args": agent_args},
        "user": {"model": config.llm_user, "args": config.llm_args_user},
        "communication": {
            "model": config.communicate_scoring.judge.model,
            "args": config.communicate_scoring.judge.model_args,
        },
        "assertions": {
            "model": DEFAULT_LLM_NL_ASSERTIONS if official else MODEL,
            "args": DEFAULT_LLM_NL_ASSERTIONS_ARGS if official else LUNA_ARGS,
        },
        "seeding": {
            "runSeed": config.seed,
            "trialSeeds": trial_seeds(config),
            "scope": "trial index within each benchmark cell",
            "forwardedTo": ["agent", "user"],
            "hallucinationRetry": "trial seed + retry number * 1000",
        },
    }


def report(folder, submission, baseline):
    # Reward and completeness come exclusively from the official evaluator.
    def rewards(data):
        return {
            (t.language, t.domain, t.canonical_task_id, t.trial): t.reward for t in data.trials if t.reward is not None
        }

    current = rewards(submission)
    previous = rewards(baseline)
    rows = (
        [json.loads(line) for line in (folder / "agent.jsonl").read_text().splitlines()]
        if (folder / "agent.jsonl").exists()
        else []
    )
    summary = submission.requested or submission.summary
    totals = None
    if (
        rows
        and all(row["usage"] and not row["transport_error"] for row in rows)
        and not summary.error_trials
        and summary.complete
    ):
        totals = {
            key: sum(row["usage"][key] for row in rows)
            for key in ("prompt_tokens", "completion_tokens", "cached_tokens")
        }
        totals["estimated_usd"] = (
            sum(row["estimated_usd"] for row in rows) if all(row["estimated_usd"] is not None for row in rows) else None
        )
        totals["agent_seconds"] = sum(row["seconds"] for row in rows)
    return {
        "score": submission.summary.score,
        "agent_totals": totals,
        "requested_score": summary.score,
        "errors": summary.error_trials,
        "missing": summary.missing_trials,
        "unscored": summary.unscored_trials,
        "changes_from_baseline": [
            {"task": key, "baseline": previous[key], "target": val}
            for key, val in current.items()
            if key in previous and previous[key] != val
        ],
    }


def main():
    parser = ArgumentParser(allow_abbrev=False)
    parser.add_argument("--chatgpt", action="store_true", help="Use ChatGPT plan usage for OpenAI models")
    parser.add_argument("--live", action="store_true")
    parser.add_argument("--ablation", action="store_true")
    parser.add_argument("--target", choices=TARGETS, action="append", help="Repeat to compare against the first target")
    parser.add_argument("--suite", choices=("pilot", "quick", "full"), default="quick")
    parser.add_argument("--refresh", action="store_true", help="Start fresh trials for the selected targets")
    parser.add_argument("--official", action="store_true", help="Keep the released user and judge models")
    args = parser.parse_args()
    profile = "official" if args.official else "development"
    targets = args.target or TARGETS[:3]
    if args.ablation:
        targets = [*targets, "without-tool"]
    targets = list(dict.fromkeys(targets))
    root = Path("dist/benchmarks").resolve() / profile
    if args.chatgpt:
        root = root / "chatgpt"
    print("Profile:", profile, args.suite, flush=True)
    if args.live and not args.chatgpt and not os.environ.get("OPENAI_API_KEY"):
        raise SystemExit("Set OPENAI_API_KEY with a provider spending limit")
    if args.live and git(".", "status", "--porcelain"):
        raise SystemExit("Run from a clean checkout")
    settings = ExecutionSettings(workers=DEFAULT_BENCHMARK_WORKERS)
    overrides = (
        {}
        if args.official
        else {
            "llm_user": MODEL,
            "llm_args_user": LUNA_ARGS,
            "communicate_scoring": {"judge": {"model": MODEL, "model_args": LUNA_ARGS}},
        }
    )
    models = []
    plans = {}
    for target in targets:
        standard = target == "llm_agent"
        if not standard:
            registry.register_agent_factory(Harness, target)
        identity = conditions(target, profile, args.live)
        if args.chatgpt:
            identity["chatgpt"] = git(
                ".", "ls-tree", "HEAD", "benchmark/chatgpt.mjs", "playground/chatgpt.js", "playground/package-lock.json"
            )
        folder = run_folder(
            root / ("full" if args.suite == "full" else "sample"), target, identity, args.refresh, args.live
        )
        template = TextRunConfig(
            agent=target,
            llm_agent=MODEL,
            llm_args_agent={**LUNA_ARGS, "parallel_tool_calls": False} if standard else AGENT_ARGS,
            num_tasks={"pilot": 1, "quick": 2, "full": None}[args.suite],
            **overrides,
        )
        plan = resolve_benchmark(
            BenchmarkRequest(
                preset="text", template=template, output=folder, languages=["en"] if args.suite == "pilot" else None
            )
        )
        count = sum(len(c.task_ids) * c.num_trials for c in plan.configs)
        if count != {"pilot": 3, "quick": 36, "full": 900}[args.suite]:
            raise SystemExit("The saved selection is larger than requested. Use --refresh or select the larger suite.")
        config = plan.configs[0]
        if not plans:
            roles = {
                "agent": config.llm_agent,
                "user": config.llm_user,
                "communication": config.communicate_scoring.judge.model,
                "assertions": DEFAULT_LLM_NL_ASSERTIONS if args.official else MODEL,
            }
            print(roles, flush=True)
            if args.chatgpt:
                models = sorted({name for model in roles.values() if (name := openai_model(model))})
                print("ChatGPT plan:", ", ".join(models), flush=True)
        effective = evaluation_settings(config, args.suite, settings.workers, args.official, target)
        if args.chatgpt:
            effective["seeding"]["forwardedTo"] = [
                role for role in effective["seeding"]["forwardedTo"] if not openai_model(roles[role])
            ]
        cached = None
        resumed = (folder / "benchmark-plan.json").exists()
        if resumed:
            saved = export_submission(folder, plan.frame)
            if saved.selection == plan.selection and saved.requested.complete and not saved.requested.error_trials:
                cached = saved
        mode = "cached" if cached else "resume" if resumed else "new"
        print(target_name(target), count, "trials", mode, flush=True)
        plans[target] = (plan, folder, identity, cached, mode, effective)
    if not args.live:
        print(
            "Dry run. No model calls.",
            "Live OpenAI calls consume ChatGPT plan usage. Other providers keep their usual billing."
            if args.chatgpt
            else "Live runs also bill simulator and evaluator requests.",
        )
        return
    os.environ["PYTHONPATH"] = str(Path(__file__).parent.resolve())
    os.environ["INSIDE_TAU_PROFILE"] = profile
    results = {}
    session = None
    for target, (plan, folder, identity, submission, _, effective) in plans.items():
        if submission is None:
            if models and session is None:
                server = subprocess.Popen(
                    ["node", "benchmark/chatgpt.mjs", *models],
                    env={k: v for k, v in os.environ.items() if k != "OPENAI_API_KEY"},
                    stdin=subprocess.PIPE,
                    stdout=subprocess.PIPE,
                    text=True,
                )
                atexit.register(server.wait)
                atexit.register(server.terminate)
                line = server.stdout.readline()
                if not line:
                    raise SystemExit("ChatGPT sign-in failed")
                session = json.loads(line)
                os.environ.update(INSIDE_TAU_KEY=session["key"], INSIDE_TAU_BASE=session["base"])
            os.environ["INSIDE_TAU_TARGET"] = target
            os.environ["INSIDE_TAU_OUTPUT"] = str(folder)
            plan_path = folder / "benchmark-plan.json"
            previous_plan = plan_path.read_bytes() if plan_path.exists() else None
            completed = False
            try:
                execute_plan(plan, folder, settings)
                completed = True
            finally:
                # A failed preflight leaves an older archive plan untouched. Once a
                # new plan is persisted, keep its exact settings even for a partial run.
                if completed or (plan_path.exists() and plan_path.read_bytes() != previous_plan):
                    (folder / "versions.json").write_text(
                        json.dumps(dict(identity, models=roles, settings=effective, submission_type="custom"), indent=2)
                    )
            submission = export_submission(folder, plan.frame)
            (folder / "submission.json").write_text(submission.model_dump_json(indent=2))
        results[target] = submission
        print(target_name(target), submission.requested.model_dump_json(), flush=True)
    comparison = {
        name: dict(
            report(plans[name][1], data, results[targets[0]]),
            folder=str(plans[name][1]),
            cached=plans[name][3] is not None,
            run_mode=plans[name][4],
        )
        for name, data in results.items()
    }
    output = root / datetime.now(UTC).strftime("%Y%m%dT%H%M%S%fZ")
    output.mkdir(parents=True)
    (output / "comparison.json").write_text(json.dumps(dict(baseline=targets[0], results=comparison), indent=2))
    print(output)


if __name__ == "__main__":
    main()
