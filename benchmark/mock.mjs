import assert from 'node:assert/strict';
let step = 0;
globalThis.fetch = async (_, init) => {
  const { messages, tools, parallel_tool_calls, model, reasoning_effort, seed } = JSON.parse(init.body);
  assert.equal(model, 'gpt-6-luna');
  if (process.env.TEST_EXPECT_SEED) assert.equal(seed, Number(process.env.TEST_EXPECT_SEED));
  assert.equal(reasoning_effort, 'none');
  assert.equal(parallel_tool_calls, tools ? false : undefined);
  assert.equal(messages[1].content, 'Hello!');
  if (!tools && process.env.TEST_REVIEW_ERROR) throw new Error('Review connection dropped');
  let answer = { content: step === 1 ? 'arguments' : 'accept' };
  if (process.env.TEST_READ_HISTORY) {
    const last = messages.at(-1);
    if (!tools) answer = { content: 'accept' };
    else if (last.role === 'tool') answer = { content: 'Done' };
    else if (last.content.includes('What did you find?'))
      answer = { content: last.content.includes('customer-42') ? 'found' : 'unknown' };
    else
      answer = {
        tool_calls: [
          {
            id: 'lookup',
            type: 'function',
            function: { name: 'find_user_id_by_email', arguments: JSON.stringify({ email: 'a@example.org' }) },
          },
        ],
      };
  } else if (tools) {
    assert.ok(tools.some(t => t.function.name === 'calculate'));
    if (!messages.some(m => m.role === 'tool')) {
      step++;
      answer = {
        tool_calls: [
          {
            id: 'one',
            type: 'function',
            function: { name: 'calculate', arguments: JSON.stringify({ expression: step === 1 ? '6*6' : '6*7' }) },
          },
        ],
      };
    } else {
      assert.ok(messages.some(m => m.role === 'tool' && m.content.includes(step === 1 ? '36' : '42')));
      answer = { content: step === 1 ? '36' : '42' };
    }
  }
  if (process.env.TEST_NO_ANSWER) answer = { content: ' ' };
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
