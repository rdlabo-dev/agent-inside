import assert from 'node:assert/strict';
import panel from '../dist/panel.json' with { type: 'json' };
import { z } from 'zod';
import { createAgent, memoryStorage, tool } from '@agent-inside/core';

const { cases, ids, setups } = panel;

async function journey(options, row, registered, revoke = false) {
  const [id, question, field, description, tokens] = row;
  const values = tokens.map(token => JSON.parse(token));
  let allowed = true;
  const executions = [],
    requests = [];
  const output = values.includes(null) ? z.number().nullable() : z.number();
  const readMeasure = tool({
    enabled: () => allowed,
    description: 'Read a measurement',
    inputSchema: z.object({ slot: z.number() }),
    outputSchema: z.object({ [field]: output.describe(description) }),
    execute({ slot }) {
      executions.push(slot);
      if (revoke) allowed = false;
      return { [field]: values[slot], privateTag: 'must-never-cross' };
    },
  });
  const scripted = {
    async doGenerate(options) {
      const call = !requests.length && values.length > 0;
      requests.push(JSON.parse(JSON.stringify(options)));
      const content = call
        ? values.map((_, slot) => ({
            type: 'tool-call',
            toolCallId: 'call' + slot,
            toolName: 'readMeasure',
            input: JSON.stringify({ slot }),
          }))
        : [{ type: 'text', text: 'done' }];
      return { content, finishReason: { unified: call ? 'tool-calls' : 'stop' }, warnings: [] };
    },
  };
  const agent = createAgent({ ...options(scripted, registered), tools: { readMeasure } });
  const storage = memoryStorage();
  if (revoke) {
    await assert.rejects(agent.run(question, { storage }), /access denied|permission|forbidden/i);
    assert.equal(requests.length, 1);
    assert.equal(executions.length, 1);
    return;
  }
  const result = await agent.run(question, { storage });
  assert.equal(result.status, 'completed', id);
  assert.equal(result.output, 'done');
  assert.equal(requests.length, values.length ? 2 : 1);
  assert.equal(result.usage.requests, requests.length);
  assert.deepEqual(
    executions,
    values.map((_, slot) => slot),
  );
  const saved = (await storage.load(result.threadId)).messages;
  assert.equal(saved[0].content, question);
  const tools = saved.at(-1).tools ?? [];
  // The SDK excludes non-portable integers from persisted read history.
  const portable = values.every(n => Math.abs(n) < 2 ** 53) ? values : [];
  assert.deepEqual(
    tools.map(t => t.output),
    JSON.parse(JSON.stringify(portable.map(n => ({ [field]: n })))),
  );
  assert.doesNotMatch(JSON.stringify([requests, saved]), /must-never-cross/);
  const notes = [];
  for (const block of requests.at(-1).prompt.filter(v => v.role === 'tool')) {
    const output = block.content[0].output;
    if (output.type === 'json') continue;
    const [original, note, ...extra] = output.value.split('\n');
    assert.deepEqual(extra, []);
    assert.deepEqual(JSON.parse(original), tools[notes.length].output);
    notes.push(JSON.parse(note).calculation);
  }
  return { requests, notes, saved, reads: executions.length, savedReads: tools.length };
}

export async function replay(options) {
  const report = [];
  for (const row of cases) {
    const [id, , field, , , expected] = row;
    const base = await journey(options, row, []);
    assert.deepEqual(base.notes, []);
    for (const configuration of setups.slice(1)) {
      const result = await journey(options, row, configuration);
      const wanted =
        expected && configuration.includes(expected[0])
          ? expected.slice(1).map(fact => ({ plugin: expected[0], field, fact }))
          : [];
      assert.deepEqual(result.notes, wanted, id);
      assert.deepEqual(result.requests[0], base.requests[0], id);
      if (!wanted.length) assert.deepEqual(result.requests, base.requests, id);
      assert.deepEqual(result.saved, base.saved, id);
      report.push([id, configuration, result.notes, result.reads, result.requests.length, result.savedReads]);
    }
  }
  const first = cases.find(row => row[4].length);
  await journey(options, [...first.slice(0, 4), first[4].slice(0, 1), null], ids, true);
  console.log(JSON.stringify(report));
}

if (import.meta.main) {
  const { forTurn } = await import('./turn.mjs');
  await replay((model, ids) => ({ model: forTurn(model, ids) }));
}
