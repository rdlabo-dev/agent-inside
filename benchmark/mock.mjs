import assert from 'node:assert/strict';
let step = 0;
globalThis.fetch = async (_, init) => {
  const { messages, tools, parallel_tool_calls, model, reasoning_effort, seed } = JSON.parse(init.body);
  assert.equal(model, 'gpt-6-luna');
  if (process.env.TEST_EXPECT_SEED) assert.equal(seed, Number(process.env.TEST_EXPECT_SEED));
  assert.equal(reasoning_effort, 'none');
  assert.equal(parallel_tool_calls, tools ? false : undefined);
  let answer;
  if (tools) {
    assert.equal(messages[1].content, 'Hello!');
    if (process.env.TEST_GENERATION_ERROR) throw new Error('Agent connection dropped');
  }
  if (process.env.TEST_NO_ANSWER) {
    answer = { content: ' ' };
  } else if (!tools) {
    assert.equal(process.env.INSIDE_TAU_TARGET, 'router-agent');
    assert.equal(messages.length, 2);
    assert.equal(messages[0].role, 'developer');
    assert.doesNotMatch(messages[0].content, /retail|Hello!/i);
    assert.equal(messages[1].role, 'user');
    assert.equal(messages[1].content, step ? 'Repeat the result' : 'Calculate 6*7');
    answer = { content: JSON.stringify({ tier: 'reasoning', confidence: 0.9 }) };
  } else {
    assert.ok(tools.some(t => t.function.name === 'calculate'));
    if (!step) {
      step++;
      answer = {
        tool_calls: [
          {
            id: 'one',
            type: 'function',
            function: { name: 'calculate', arguments: JSON.stringify({ expression: '6*7' }) },
          },
        ],
      };
    } else {
      const results = messages.filter(message => message.role === 'tool');
      assert.equal(results.length, 1);
      if (messages.at(-1).role === 'user') assert.equal(messages.at(-1).content, 'Repeat the result');
      // Agent Inside quotes text results to distinguish them from JSON numbers.
      answer = { content: results[0].content.replace(/^'(.*)'$/, '$1') };
    }
  }
  return Response.json({
    id: 'offline',
    object: 'chat.completion',
    created: 1,
    model,
    choices: [
      { index: 0, message: { role: 'assistant', ...answer }, finish_reason: answer.tool_calls ? 'tool_calls' : 'stop' },
    ],
    usage: { prompt_tokens: 10, completion_tokens: 2, total_tokens: 12 },
  });
};
