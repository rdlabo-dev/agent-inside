import json
import os
import subprocess
from functools import partial
from pathlib import Path
from time import monotonic

from litellm import BadRequestError, cost_per_token, get_llm_provider, register_model
from tau2.agent.llm_agent import LLMAgent
from tau2.data_model.message import AssistantMessage, MultiToolMessage, ToolCall, ToolMessage, UserMessage
from tau2.environment.toolkit import MUTATES_STATE_ATTR, TOOL_TYPE_ATTR, ToolType
from tau2.registry import registry

ROOT = Path(__file__).resolve().parents[1]
MODEL = "gpt-6-luna"
# The pinned LiteLLM predates Luna. Use its standard OpenAI chat transport and prices.
# https://developers.openai.com/api/docs/models/gpt-6-luna
register_model(
    {
        MODEL: {
            "litellm_provider": "openai",
            "mode": "chat",
            "input_cost_per_token": 0.10e-6,
            "cache_read_input_token_cost": 0.01e-6,
            "output_cost_per_token": 0.50e-6,
        }
    }
)
AGENT_ARGS = {"reasoning_effort": "none"}
# Forward the same effort through LiteLLM even when its parameter table lacks Luna.
LUNA_ARGS = {"extra_body": AGENT_ARGS}


def openai_model(model):
    # The pinned LiteLLM catalog predates the released GPT-5 judges.
    if "/" not in model and model.startswith("gpt-"):
        return model
    if "/" in model and not model.startswith("openai/"):
        return None
    try:
        name, provider, *_ = get_llm_provider(model)
    except BadRequestError:
        return None
    return name.removeprefix("responses/") if provider == "openai" else None


def node_model_args(args):
    return {**(args or {}), "parallel_tool_calls": False}


class Harness(LLMAgent):
    def __init__(self, tools, domain_policy, llm, llm_args=None, **_):
        super().__init__(tools, domain_policy, llm, llm_args)
        self.process = None
        self.chatgpt = os.getenv("INSIDE_TAU_BASE") and openai_model(llm)

    def is_stop(self, message):
        # Model/step failures must reach the evaluator, not infrastructure retries.
        return bool((message.raw_data or {}).get("harness_failure"))

    def stop(self, message=None, state=None):
        if self.process:
            self.process.terminate()
            self.process.wait()
            self.process = None

    def generate_next_message(self, message, state):
        start = monotonic()
        if self.process is None:
            settings = node_model_args(self.llm_args)
            env = os.environ.copy()
            if self.chatgpt:
                settings.pop("seed", None)
                env["OPENAI_API_KEY"] = env.pop("INSIDE_TAU_KEY")
            else:
                env.pop("INSIDE_TAU_BASE", None)
                env.pop("INSIDE_TAU_KEY", None)
            self.process = subprocess.Popen(
                ["node", "benchmark/agent.mjs"],
                cwd=ROOT,
                env=env,
                text=True,
                encoding="utf-8",
                stdin=subprocess.PIPE,
                stdout=subprocess.PIPE,
            )
            self.send(
                {
                    "opening": [item.model_dump(include={"role", "content"}) for item in state.messages],
                    "policy": self.system_prompt,
                    "model": self.chatgpt or self.llm,
                    "settings": settings,
                    "reads": [
                        tool.name
                        for tool in self.tools
                        if (func := getattr(tool, "_func", None))
                        and getattr(func, TOOL_TYPE_ATTR, None) == ToolType.READ
                        and getattr(func, MUTATES_STATE_ATTR, True) is False
                    ]
                    if env["INSIDE_TAU_TARGET"] == "read-history"
                    else [],
                    "tools": [tool.openai_schema["function"] for tool in self.tools],
                }
            )
        if isinstance(message, MultiToolMessage):
            [message] = message.tool_messages
        if isinstance(message, ToolMessage):
            self.send({"id": message.id, "result": message.content, "error": message.error})
        elif isinstance(message, UserMessage):
            self.send({"question": message.content})
        else:
            raise ValueError("Unsupported message")
        result = {"usage": None, "transport_error": True}
        for line in self.process.stdout:
            packet = json.loads(line)
            if "progress" not in packet:
                result = packet
                break
            result["usage"] = packet["progress"]
        call = result.get("call")
        usage = result["usage"]
        cost = None
        if usage and not self.chatgpt:
            cost = sum(
                cost_per_token(
                    model=self.llm,
                    prompt_tokens=usage["prompt_tokens"],
                    completion_tokens=usage["completion_tokens"],
                    cache_read_input_tokens=usage["cached_tokens"],
                )
            )
        elapsed = monotonic() - start
        if folder := os.getenv("INSIDE_TAU_OUTPUT"):
            row = {
                "transport_error": result.get("transport_error", False),
                "usage": usage,
                "estimated_usd": cost,
                "seconds": elapsed,
                "failure": result.get("failure"),
            }
            with (Path(folder) / "agent.jsonl").open("a") as log:
                log.write(json.dumps(row) + "\n")
        if result.get("transport_error"):
            raise ConnectionError("Agent disconnected before returning its message")
        failure = result.get("failure")
        response = AssistantMessage.text(
            cost=cost,
            content="###STOP###" if failure else result.get("text", ""),
            raw_data={"harness_failure": failure} if failure else None,
            tool_calls=[ToolCall(**call)] if call else None,
            usage=result.get("usage"),
            generation_time_seconds=elapsed,
        )
        state.messages.extend([message, response])
        return response, state

    def send(self, value):
        print(json.dumps(value), file=self.process.stdin, flush=True)


def chatgpt_completion(completion, model, **kwargs):
    name = openai_model(model)
    if name is None:
        return completion(model=model, **kwargs)
    kwargs.pop("seed", None)
    extra = dict(kwargs.pop("extra_body", {}) or {})
    effort = extra.pop("reasoning_effort", kwargs.pop("reasoning_effort", None))
    if effort:
        extra["reasoning"] = {"effort": effort}
    return completion(
        model="openai/responses/" + name,
        api_base=os.environ["INSIDE_TAU_BASE"],
        api_key=os.environ["INSIDE_TAU_KEY"],
        extra_body=extra,
        **kwargs,
    )


def register():
    profile = os.environ.get("INSIDE_TAU_PROFILE")
    if os.getenv("INSIDE_TAU_BASE"):
        from tau2.utils import llm_utils

        llm_utils.completion = partial(chatgpt_completion, llm_utils.completion)
    # The pinned assertion evaluator has no per-run model parameter.
    if profile == "development":
        from tau2.evaluator import evaluator_nl_assertions as assertions

        assertions.DEFAULT_LLM_NL_ASSERTIONS = MODEL
        assertions.DEFAULT_LLM_NL_ASSERTIONS_ARGS = LUNA_ARGS
    target = os.environ["INSIDE_TAU_TARGET"]
    if target != "llm_agent":
        registry.register_agent_factory(Harness, target)
