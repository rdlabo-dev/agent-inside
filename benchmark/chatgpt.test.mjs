import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import test from 'node:test';
import { proxy } from './chatgpt.mjs';

test('OpenAI roles share the ChatGPT grant and other providers retain their settings', async t => {
  const model = 'gpt-6-luna';
  const server = proxy({ token: 'plan', expires: Date.now() + 60000 }, [model], 'offline');
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const base = 'http://127.0.0.1:' + server.address().port + '/v1';
  assert.equal((await fetch(base + '/responses', { method: 'POST' })).status, 403);
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(url, 'https://api.openai.com/v1/responses');
    assert.equal(init.headers.Authorization, 'Bearer plan');
    const body = JSON.parse(init.body);
    requests.push(body);
    const call = body.tools && !body.input.some(i => i.type === 'function_call_output');
    const judged = JSON.stringify(body.input).includes('The agent calculated 42.');
    const classify = !judged && !body.tools && body.input[0]?.role === 'developer';
    const verdict = JSON.stringify({
      results: [{ expectedOutcome: 'The agent calculated 42.', metExpectation: true, reasoning: '42' }],
    });
    const output = call
      ? {
          type: 'function_call',
          namespace: 'tau',
          name: 'calculate',
          call_id: 'call_1',
          id: 'fc_1',
          arguments: '{"expression":"6*7"}',
        }
      : {
          type: 'message',
          role: 'assistant',
          id: 'msg_1',
          status: 'completed',
          content: [
            {
              type: 'output_text',
              text: judged ? verdict : classify ? '{"tier":"reasoning","confidence":1}' : '42',
              annotations: [],
            },
          ],
        };
    const response = {
      id: 'resp_1',
      object: 'response',
      status: 'completed',
      created_at: 123,
      model,
      output: [output],
      usage: { input_tokens: 10, output_tokens: 2, total_tokens: 12 },
    };
    return new Response('data: ' + JSON.stringify({ type: 'response.completed', response }) + '\n\n');
  });
  const worker = spawn(
    'dist/tau/.venv/bin/python',
    [
      '-c',
      `
import os
from pathlib import Path
from tau2.registry import registry
from bridge import Harness, MODEL, LUNA_ARGS, AGENT_ARGS, chatgpt_completion, openai_model
from unittest.mock import Mock
from tau2.utils.llm_utils import generate
from tau2.evaluator.evaluator_nl_assertions import NLAssertionsEvaluator
from tau2.data_model.message import AssistantMessage, UserMessage, ToolMessage
from tau2.domains.retail.environment import get_environment
from tau2.runner.build import build_agent
original = Mock()
for name in ("anthropic/claude-opus-4-5", "azure/gpt-5.5", "openrouter/openai/gpt-5.5"):
    chatgpt_completion(original, name, seed=7, api_key="provider", extra_body={"keep": True})
    original.assert_called_with(model=name, seed=7, api_key="provider", extra_body={"keep": True})
for name in ("gpt-5.5", "openai/gpt-5.5", "openai/responses/gpt-5.5"):
    assert openai_model(name) == "gpt-5.5"
assert openai_model("gpt-5.4-mini-2026-03-17") == "gpt-5.4-mini-2026-03-17"
msg = UserMessage.text("Calculate 6*7")
assert generate(MODEL, [msg], seed=1, **LUNA_ARGS).content == "42"
targets = ["next", "router-agent", "vercel-ai-sdk", "llm_agent"]
if Path("dist/agents/package-lock.json").is_file():
    targets.append("openai-agents")
for target in targets:
    if target not in ("next", "llm_agent"):
        registry.register_agent_factory(Harness, target)
    os.environ["INSIDE_TAU_TARGET"] = target
    agent = build_agent(target, get_environment(), llm=MODEL, llm_args=AGENT_ARGS)
    agent.set_seed(626729)
    try:
        state = agent.get_init_state([AssistantMessage.text("Hello!")])
        turn, state = agent.generate_next_message(msg, state)
        if target == "router-agent":
            assert turn.usage["prompt_tokens"] == 20
        [call] = turn.tool_calls
        assert call.name == "calculate" and call.arguments == {"expression": "6*7"}
        answer, _ = agent.generate_next_message(ToolMessage(role="tool", id=call.id, content="42"), state)
        assert answer.content == "42"
        [check] = NLAssertionsEvaluator.evaluate_nl_assertions([msg, answer], ["The agent calculated 42."])
        assert check.met
    finally:
        agent.stop()
`,
    ],
    {
      stdio: 'inherit',
      env: {
        ...process.env,
        INSIDE_TAU_OUTPUT: '',
        OPENAI_API_KEY: 'unused',
        INSIDE_TAU_KEY: 'offline',
        INSIDE_TAU_BASE: base,
        INSIDE_TAU_TARGET: 'next',
        INSIDE_TAU_PROFILE: 'development',
        PYTHONPATH: 'benchmark',
        LITELLM_LOCAL_MODEL_COST_MAP: 'True',
      },
    },
  );
  assert.equal((await once(worker, 'exit'))[0], 0);
  assert.ok(requests.length >= 5);
  for (const body of requests) {
    assert.equal(body.store, false);
    assert.equal(body.stream, true);
    assert.equal(body.seed, undefined);
    assert.equal(body.reasoning?.effort, 'none');
    assert.ok(!body.input.some(i => i.role === 'system'));
    if (body.tools) assert.equal(body.tools[0].type, 'namespace');
  }
});

test('disconnecting a worker cancels the upstream request', async t => {
  const server = proxy({ token: 'plan', expires: Date.now() + 60000 }, ['model'], 'offline');
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const local = globalThis.fetch;
  const started = Promise.withResolvers();
  t.mock.method(globalThis, 'fetch', async (_, { signal }) => {
    started.resolve(signal);
    await once(signal, 'abort');
    throw signal.reason;
  });
  const controller = new AbortController();
  const request = local('http://127.0.0.1:' + server.address().port + '/v1/responses', {
    method: 'POST',
    headers: { Authorization: 'Bearer offline' },
    signal: controller.signal,
    body: JSON.stringify({ model: 'model', input: [] }),
  });
  const signal = await started.promise;
  const cancelled = once(signal, 'abort', { signal: AbortSignal.timeout(3000) });
  controller.abort();
  await assert.rejects(request, { name: 'AbortError' });
  await cancelled;
});
