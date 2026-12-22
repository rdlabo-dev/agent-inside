"""Run a real simulator tool through the same entry point as a worker, without credentials."""

import os

from bridge import Harness
from tau2.data_model.message import AssistantMessage, ToolMessage, UserMessage
from tau2.domains.retail.environment import get_environment
from tau2.registry import registry
from tau2.runner.build import build_agent

os.environ.update(OPENAI_API_KEY="offline", NODE_OPTIONS="--import=./benchmark/mock.mjs")
env = get_environment()
# 'next' must have been registered by the worker bootstrap.
for target, requests in (("next", 5), ("native", 2), ("without-tool", 2)):
    if target != "next":
        registry.register_agent_factory(Harness, target)
    os.environ["INSIDE_TAU_TARGET"] = target
    agent = build_agent(target, env, llm="gpt-4.1-2025-04-14")
    try:
        state = agent.get_init_state([AssistantMessage.text("Hello!")])
        turn, state = agent.generate_next_message(UserMessage.text("Calculate 6*7"), state)
        [call] = turn.tool_calls
        assert call.name == "calculate"
        value = env.make_tool_call(call.name, **call.arguments)
        answer, state = agent.generate_next_message(ToolMessage(role="tool", id=call.id, content=str(value)), state)
        assert answer.content == ("42" if target == "next" else "36")
        assert turn.usage["prompt_tokens"] + answer.usage["prompt_tokens"] == requests * 10
        print(target, "received", answer.content)
    finally:
        agent.stop()

# Step exhaustion is a scored agent outcome, never a retryable transport error.
os.environ.update(INSIDE_TAU_TARGET="next", TEST_NO_ANSWER="1")
agent = build_agent("next", env, llm="gpt-4.1-2025-04-14")
try:
    state = agent.get_init_state([AssistantMessage.text("Hello!")])
    stopped, _ = agent.generate_next_message(UserMessage.text("Calculate 6*7"), state)
    stopped.validate()
    assert agent.is_stop(stopped) and stopped.raw_data["harness_failure"] == "max_steps"
finally:
    agent.stop()
