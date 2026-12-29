import test from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import { execute } from './sdk.mjs';

const model = 'gpt-6-luna';
const job = {
  model,
  arm: 'baseline',
  case: { question: 'Check available seats', gold: 'secret_label' },
  adapter: () => ({
    tools: {
      lookup: {
        description: 'List seats',
        outputSchema: z.strictObject({ seats: z.number() }),
        execute: () => ({ seats: 2 }),
      },
    },
    grade: ({ answer, reads }) => ({ success: answer === '2' && reads.length === 1 }),
  }),
};

function response(item) {
  return {
    id: 'resp_test',
    created_at: 0,
    object: 'response',
    status: 'completed',
    model,
    error: null,
    incomplete_details: null,
    output: [{ id: 'item0', status: 'completed', ...item }],
    usage: {
      input_tokens: 101,
      output_tokens: 7,
      total_tokens: 108,
      input_tokens_details: { cached_tokens: 42 },
      output_tokens_details: { reasoning_tokens: 2 },
    },
  };
}

function propose() {
  return response({ type: 'function_call', call_id: 'call0', name: 'lookup', arguments: '{}' });
}

function say(text) {
  return response({ type: 'message', role: 'assistant', content: [{ type: 'output_text', text, annotations: [] }] });
}

test('SDK reads the fixture before answering and charges both requests', async () => {
  let calls = 0;
  const result = await execute(job, async body => {
    assert.equal(body.input[0].role, 'developer');
    assert.equal(body.reasoning.effort, 'none');
    assert(!JSON.stringify(body).includes(job.case.gold));
    if (!calls++) return propose();
    assert.equal(body.input.find(m => m.type === 'function_call_output').output, '{"seats":2}');
    return say('2');
  });
  assert.equal(result.status, 'completed');
  assert.equal(result.success, true);
  assert.equal(result.toolCalls, 1);
  assert.equal(result.llmCalls, 2);
  assert.equal(result.inputTokens, 202);
  assert.equal(result.outputTokens, 14);
  assert.equal(result.cached, 84);
  assert.equal(result.reasoning, 4);
  assert.equal(result.turns, 1);
});

test('a local clarification stays in thread history without a provider call', async () => {
  const study = {
    ...job.adapter(),
    transform({ reads, body, turn }) {
      if (turn === 1 && reads.length) return { direct: 'Which date?' };
      return { body };
    },
    reply({ answer }) {
      if (answer === 'Which date?') return 'On Thursday';
    },
  };
  let calls = 0;
  const result = await execute({ ...job, adapter: () => study }, async body => {
    if (!calls++) {
      assert(!JSON.stringify(body).includes('Thursday'));
      return propose();
    }
    assert.match(JSON.stringify(body.input), /Which date\?.*On Thursday/);
    return say('2');
  });
  assert.equal(result.status, 'completed');
  assert.equal(result.success, true);
  assert.deepEqual(result.answers, ['Which date?', '2']);
  assert.deepEqual(
    result.byTurn.map(t => t.llmCalls),
    [1, 1],
  );
  assert.equal(result.directCalls, 1);
  assert.equal(result.inputTokens, 202);
});

test('provider failure retains observed usage and interrupts the path', async () => {
  let calls = 0;
  await assert.rejects(
    execute(job, async () => {
      if (!calls++) return propose();
      throw Error('transport');
    }),
    error => {
      assert.equal(error.message, 'transport');
      assert.equal(error.partial.inputTokens, 101);
      assert.equal(error.partial.toolCalls, 1);
      assert.equal(error.partial.llmCalls, 2);
      return true;
    },
  );
  assert.equal(calls, 2);
});

test('a read with an undeclared field cannot become oracle evidence', async () => {
  const study = job.adapter();
  study.tools.lookup.execute = () => ({ seats: 2, hidden: 'do not disclose' });
  let calls = 0;
  await assert.rejects(
    execute({ ...job, adapter: () => study }, async () => {
      calls++;
      return propose();
    }),
    error => error.partial?.toolCalls === 1 && error.partial.inputTokens === 101,
  );
  assert.equal(calls, 1);
});

test('unresolved clarification at the cap cannot count as a successful task', async () => {
  const study = {
    ...job.adapter(),
    reply: () => 'On Thursday',
    grade: () => ({ success: true }),
  };
  const result = await execute({ ...job, adapter: () => study }, async () => say('Which date?'));
  assert.equal(result.status, 'turn_limit');
  assert.equal(result.turns, 5);
  assert.equal(result.success, false);
  assert.equal(result.inputTokens, 505);
  assert.equal(result.toolCalls, 0);
});
