"""Run a real simulator tool through the same entry point as a worker, without credentials."""

import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest.mock import patch

from bridge import AGENT_ARGS, LUNA_ARGS, MODEL, Harness
from run import build_digest, evaluation_settings, report, run_folder, target_name
from tau2.data_model.message import AssistantMessage, ToolMessage, UserMessage
from tau2.domains.retail.environment import get_environment
from tau2.evaluator import evaluator_nl_assertions as assertions
from tau2.registry import registry
from tau2.runner.build import build_agent

os.environ.update(OPENAI_API_KEY="offline", NODE_OPTIONS="--import=./benchmark/mock.mjs")
# A development worker must never silently bill the released assertion judge.
if os.getenv("INSIDE_TAU_PROFILE") == "development":
    with patch.object(assertions, "generate", return_value=SimpleNamespace(content="{}")) as judge:
        assertions.NLAssertionsEvaluator.evaluate_nl_assertions([], ["The agent greeted the user."])
        assert judge.call_args.kwargs["model"] == MODEL

env = get_environment()
os.environ["TEST_EXPECT_SEED"] = "626729"
# 'next' must have been registered by the worker bootstrap.
targets = [("next", 5), ("vercel-ai-sdk", 2), ("without-tool", 2), ("agent-only", 2), ("router-agent", 3)]
if Path("dist/agents/package-lock.json").is_file():
    targets.append(("openai-agents", 2))
for target, requests in targets:
    if target != "next":
        registry.register_agent_factory(Harness, target)
    os.environ["INSIDE_TAU_TARGET"] = target
    agent = build_agent(target, env, llm=MODEL, llm_args=AGENT_ARGS)
    agent.set_seed(626729)
    try:
        state = agent.get_init_state([AssistantMessage.text("Hello!")])
        turn, state = agent.generate_next_message(UserMessage.text("Calculate 6*7"), state)
        [call] = turn.tool_calls
        assert call.name == "calculate"
        value = env.make_tool_call(call.name, **call.arguments)
        answer, state = agent.generate_next_message(ToolMessage(role="tool", id=call.id, content=str(value)), state)
        assert answer.content == ("42" if target == "next" else "36")
        assert turn.usage["prompt_tokens"] + answer.usage["prompt_tokens"] == requests * 10
        if target in ("agent-only", "router-agent"):
            reply, state = agent.generate_next_message(UserMessage.text("Repeat the result"), state)
            assert reply.content == "36"
            assert reply.usage["prompt_tokens"] == (requests - 1) * 10
        print(target_name(target), "received", answer.content)
    finally:
        agent.stop()
del os.environ["TEST_EXPECT_SEED"]

registry.register_agent_factory(Harness, "read-history")
for target in ("next", "read-history"):
    # The next turn can use a previous read. A failed refresh invalidates it.
    os.environ.update(INSIDE_TAU_TARGET=target, TEST_READ_HISTORY="1")
    agent = build_agent(target, env, llm=MODEL, llm_args=AGENT_ARGS)
    try:
        state = agent.get_init_state([AssistantMessage.text("Hello!")])
        lookup = "find_user_id_by_email"
        for question, name, result, error, expected in [
            ("Look up A", lookup, "customer-42", False, "found"),
            ("Look up A", lookup, "failed", True, "unknown"),
            ("Look up A", lookup, "customer-42", False, "found"),
            ("Calculate", "calculate", "42", False, "unknown"),
            ("Look up A", lookup, "customer-42" + "a" * 6500, False, "found"),
            ("Look up B", lookup, "customer-43" + "b" * 6500, False, "newest"),
            ("Look up A", lookup, "customer-42" + "a" * 12288, False, "unknown"),
        ]:
            turn, state = agent.generate_next_message(UserMessage.text(question), state)
            [call] = turn.tool_calls
            assert call.name == name
            _, state = agent.generate_next_message(
                ToolMessage(role="tool", id=call.id, content=result, error=error), state
            )
            reply, state = agent.generate_next_message(UserMessage.text("What did you find?"), state)
            assert reply.content == ("unknown" if target == "next" else expected), (target, question, reply.content)
    finally:
        agent.stop()
        del os.environ["TEST_READ_HISTORY"]

# Step exhaustion is a scored agent outcome, never a retryable transport error.
os.environ.update(INSIDE_TAU_TARGET="next", TEST_NO_ANSWER="1")
agent = build_agent("next", env, llm=MODEL, llm_args=AGENT_ARGS)
try:
    state = agent.get_init_state([AssistantMessage.text("Hello!")])
    stopped, _ = agent.generate_next_message(UserMessage.text("Calculate 6*7"), state)
    stopped.validate()
    assert agent.is_stop(stopped) and stopped.raw_data["harness_failure"] == "max_steps"
finally:
    agent.stop()

# A successful retry cannot make usage lost during a transport failure complete.
del os.environ["TEST_NO_ANSWER"]
with TemporaryDirectory() as folder:
    os.environ["INSIDE_TAU_OUTPUT"] = folder
    os.environ["TEST_REVIEW_ERROR"] = "1"
    for attempt in range(2):
        agent = build_agent("next", env, llm=MODEL, llm_args=AGENT_ARGS)
        try:
            state = agent.get_init_state([AssistantMessage.text("Hello!")])
            turn, _ = agent.generate_next_message(UserMessage.text("Calculate 6*7"), state)
            assert attempt == 1 and turn.tool_calls
        except ConnectionError:
            assert attempt == 0
            del os.environ["TEST_REVIEW_ERROR"]
        finally:
            agent.stop()
    first, retry = [json.loads(line) for line in (Path(folder) / "agent.jsonl").read_text().splitlines()]
    assert first["usage"]["prompt_tokens"] == 10 and first["usage"]["completion_tokens"] == 2
    assert first["seconds"] > 0 and retry["usage"]["prompt_tokens"] == 40
    saved = SimpleNamespace(
        trials=[],
        requested=None,
        summary=SimpleNamespace(error_trials=0, missing_trials=0, unscored_trials=0, complete=True, score=0),
    )
    assert report(Path(folder), saved, saved)["agent_totals"] is None


# Rebuilding the same checkout must invalidate results from a different executable.
with TemporaryDirectory() as folder:
    dist = Path(folder)
    (dist / "index.js").write_text("export {}")
    before = build_digest(dist)
    (dist / "turn_bg.wasm").write_bytes(b"first")
    built = build_digest(dist)
    (dist / "turn_bg.wasm").write_bytes(b"second")
    assert before != built != build_digest(dist)

# A different external configuration must not silently start another paid baseline.
with TemporaryDirectory() as folder:
    root = Path(folder)
    target = "vercel-ai-sdk"
    first = run_folder(root, target, {"model": "a"}, refresh=False, live=True)
    first.mkdir(parents=True)
    (first / "benchmark-plan.json").touch()
    assert run_folder(root, target, {"model": "a"}, refresh=False, live=True) == first
    try:
        run_folder(root, target, {"model": "b"}, refresh=False, live=True)
    except SystemExit as error:
        assert "--refresh" in str(error)
    else:
        raise AssertionError("Unexpected external rerun")
    assert run_folder(root, target, {"model": "b"}, refresh=True, live=True) != first


# Result archives must carry the exact model settings needed to reproduce a run.
config = SimpleNamespace(
    llm_agent="agent-model",
    llm_args_agent={"reasoning_effort": "none"},
    llm_user="user-model",
    llm_args_user={"temperature": 0},
    seed=300,
    num_trials=2,
    communicate_scoring=SimpleNamespace(
        judge=SimpleNamespace(model="judge-model", model_args={"reasoning_effort": "low"})
    ),
)
settings = evaluation_settings(config, "quick", 4, False, "next")
assert settings["suite"] == "quick" and settings["workers"] == 4
assert settings["agent"] == {
    "model": "agent-model",
    "args": {"reasoning_effort": "none", "parallel_tool_calls": False},
}
assert settings["user"]["args"] == {"temperature": 0}
assert settings["communication"]["args"] == {"reasoning_effort": "low"}
assert settings["assertions"]["model"] == MODEL and settings["assertions"]["args"] == LUNA_ARGS
assert settings["seeding"] == {
    "runSeed": 300,
    "trialSeeds": [626729, 373753],
    "scope": "trial index within each benchmark cell",
    "forwardedTo": ["agent", "user"],
    "hallucinationRetry": "trial seed + retry number * 1000",
}
