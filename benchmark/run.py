"""Run the unmodified text-v1 plan. Only the registered text participant changes."""

import json
import os
import subprocess
import sys
from datetime import UTC, datetime
from pathlib import Path

from bridge import Harness
from tau2.config import DEFAULT_BENCHMARK_WORKERS
from tau2.data_model.simulation import TextRunConfig
from tau2.metrics.benchmark import export_submission
from tau2.registry import registry
from tau2.runner.presets import BenchmarkRequest, ExecutionSettings, execute_plan, resolve_benchmark

TARGETS = ("native", "main", "next", "without-tool")
MODEL = "gpt-4.1-2025-04-14"


def git(path, *args):
    return subprocess.check_output(["git", "-C", path, *args], text=True).strip()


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
    totals = None
    if (
        rows
        and all(row["usage"] and not row["transport_error"] for row in rows)
        and not submission.summary.error_trials
        and submission.summary.complete
    ):
        totals = {
            key: sum(row["usage"][key] for row in rows)
            for key in ("prompt_tokens", "completion_tokens", "cached_tokens")
        }
        totals["estimated_usd"] = sum(row["estimated_usd"] for row in rows)
        totals["agent_seconds"] = sum(row["seconds"] for row in rows)
    return {
        "score": submission.summary.score,
        "agent_totals": totals,
        "errors": submission.summary.error_trials,
        "missing": submission.summary.missing_trials,
        "unscored": submission.summary.unscored_trials,
        "changes_from_main": [
            {"task": key, "main": previous[key], "target": val}
            for key, val in current.items()
            if key in previous and previous[key] != val
        ],
    }


def main():
    args = sys.argv[1:]
    if args not in ([], ["--live"], ["--live", "--ablation"]):
        raise SystemExit("Usage: npm run benchmark [-- --live [--ablation]]")
    targets = TARGETS if "--ablation" in args else TARGETS[:3]
    output = Path("dist/benchmarks").resolve() / datetime.now(UTC).strftime("%Y%m%dT%H%M%SZ")
    settings = ExecutionSettings(workers=DEFAULT_BENCHMARK_WORKERS)
    plans = {}
    for target in targets:
        registry.register_agent_factory(Harness, target)
        template = TextRunConfig(agent=target, llm_agent=MODEL)
        plan = resolve_benchmark(BenchmarkRequest(preset="text", template=template, output=output / target))
        execute_plan(plan, output / target, settings, dry_run=True)
        plans[target] = plan
        print(
            target,
            plan.frame.benchmark_version,
            len(plan.configs),
            "cells",
            sum(len(c.task_ids) * c.num_trials for c in plan.configs),
            "trials",
            MODEL,
            flush=True,
        )
    if not args:
        print("Dry run. No model calls. Live runs also bill simulator and evaluator requests.")
        return
    if not os.environ.get("OPENAI_API_KEY"):
        raise SystemExit("Set OPENAI_API_KEY with a provider spending limit")
    revisions = {}
    for name, path in (("main", "dist/main"), ("next", ".")):
        if (
            not (Path(path) / ".git").exists()
            or git(path, "status", "--porcelain")
            or not Path(path, "sdk/typescript/core/dist/index.js").is_file()
        ):
            raise SystemExit(f"Build a clean {name} checkout first")
        revisions[name] = git(path, "rev-parse", "HEAD")
    if revisions["main"] != git(".", "rev-parse", "origin/main"):
        raise SystemExit("Build dist/main from origin/main")
    output.mkdir(parents=True)
    print(output, flush=True)
    (output / "versions.json").write_text(
        json.dumps(
            dict(
                revisions,
                targets=targets,
                model=MODEL,
                benchmark=git("dist/tau", "rev-parse", "HEAD"),
                submission_type="custom",
            ),
            indent=2,
        )
    )
    # The official controller launches workers with python -m in fresh interpreters.
    os.environ["PYTHONPATH"] = str(Path(__file__).parent.resolve())
    results = {}
    for target, plan in plans.items():
        folder = output / target
        os.environ["INSIDE_TAU_TARGET"] = target
        os.environ["INSIDE_TAU_OUTPUT"] = str(folder)
        execute_plan(plan, folder, settings)
        submission = export_submission(folder, plan.frame)
        (folder / "submission.json").write_text(submission.model_dump_json(indent=2))
        results[target] = submission
        print(target, submission.summary.model_dump_json(), flush=True)
    comparison = {name: report(output / name, data, results["main"]) for name, data in results.items()}
    (output / "comparison.json").write_text(json.dumps(comparison, indent=2))


if __name__ == "__main__":
    main()
