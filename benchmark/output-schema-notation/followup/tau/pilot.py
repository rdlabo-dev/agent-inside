"""Run from the SDK root with the pinned tau2 interpreter and benchmark on PYTHONPATH."""

import json
import os
import subprocess
import sys
from pathlib import Path

import run
from tau2.data_model.simulation import TextRunConfig
from tau2.metrics.benchmark import export_submission
from tau2.registry import registry
from tau2.runner.presets import BenchmarkRequest, ExecutionSettings, execute_plan, resolve_benchmark
from unions import projections


def plan(out, pilot=True):
    template = TextRunConfig(
        agent="next",
        llm_agent=run.MODEL,
        llm_args_agent=run.AGENT_ARGS,
        llm_user=run.MODEL,
        llm_args_user=run.LUNA_ARGS,
        communicate_scoring={"judge": {"model": run.MODEL, "model_args": run.LUNA_ARGS}},
        num_tasks=1 if pilot else None,
    )
    return resolve_benchmark(
        BenchmarkRequest(preset="text", template=template, output=out, languages=["en"] if pilot else None)
    )


def prepare(out, catalog):
    agent = Path("benchmark/agent.mjs").read_text()
    assert agent.count("outputSchema: z.json()") == 1
    agent = agent.replace("outputSchema: z.json()", "outputSchema: typed(name,z.json())")
    (out / "agent.mjs").write_text(
        "import {typed} from '" + (Path(__file__).parent / "wire.mjs").resolve().as_uri() + "';\n" + agent
    )
    selected = {}
    for cell, tools in catalog.items():
        if not cell.startswith("en-"):
            continue
        selected[cell] = {
            k: dict(schema=d["schema"], official=d["official"], hint=projections(d["schema"])["U2"])
            for k, d in tools.items()
        }
    (out / "catalog.json").write_text(json.dumps(selected, ensure_ascii=False))


if __name__ == "__main__":
    assert run.git("dist/tau", "rev-parse", "HEAD") == "9daa383b5fe51615248e320759c86a9e100ba5fa"
    registry.register_agent_factory(run.Harness, "next")
    out = Path(os.environ["PILOT_DIR"]).resolve()
    out.mkdir(exist_ok=True, parents=True)
    prepare(out, json.loads(Path(sys.argv[1]).read_text()))
    live = "--live" in sys.argv
    server = None
    try:
        if live:
            server = subprocess.Popen(
                ["node", os.environ.get("RELAY", "benchmark/chatgpt.mjs"), run.MODEL],
                stdin=subprocess.PIPE,
                stdout=subprocess.PIPE,
                text=True,
            )
            session = json.loads(server.stdout.readline())
            os.environ.update(
                INSIDE_TAU_KEY=session["key"],
                INSIDE_TAU_BASE=session["base"],
                INSIDE_TAU_TARGET="next",
                INSIDE_TAU_PROFILE="development",
            )
        for arm in ("None", "Current", "U2"):
            folder = out / arm
            config = plan(folder)
            assert sum(len(c.task_ids) * c.num_trials for c in config.configs) == 3
            os.environ.update(INSIDE_TAU_OUTPUT=str(folder), NOTATION_ARM=arm)
            execute_plan(config, folder, ExecutionSettings(workers=1, global_limit=3), dry_run=not live)
            if live:
                submission = export_submission(folder, config.frame)
                (folder / "submission.json").write_text(submission.model_dump_json(indent=2))
                print(arm, submission.requested.model_dump_json()[:200])
    finally:
        if server:
            server.terminate()
            server.wait()
