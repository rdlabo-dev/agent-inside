import assert from 'node:assert/strict';
import panel from '../dist/panel.json' with { type: 'json' };
import { z } from 'zod';
import { createAgent, memoryStorage, tool } from '@agent-inside/core';

const { cases, setups } = panel;

export async function journey(row, plugins, shape, revoke = false, projection) {
  const [id, question, field, description, tokens] = row;
  const values = tokens.map(token => JSON.parse(token));
  let allowed = true;
  const executions = [],
    requests = [];
  const output = values.includes(null) ? z.number().nullable() : z.number();
  const columns = { [field]: output.describe(description) };
  const records = values.map(value => ({ [field]: value }));
  for (const [other, [label, value]] of Object.entries(row[6] ?? {})) {
    columns[other] = z.number().nullable().describe(label);
    records[0][other] = value;
  }
  if (shape !== 'single') {
    if (!Object.hasOwn(columns, 'title')) {
      columns.title = z.string();
      records.forEach((item, i) => (item.title = 'Offer ' + i));
    }
    if (!Object.hasOwn(columns, 'priceJPY')) {
      columns.priceJPY = z.number().describe('Price including tax (JPY)');
      records.forEach((item, i) => (item.priceJPY = 3200 + i));
    }
  }
  const record = z.object(columns);
  const reads = shape === 'list' && values.length ? [{ items: records }] : records;
  const readMeasure = tool({
    enabled: () => allowed,
    description: 'Read a measurement',
    inputSchema: z.object({ slot: z.number() }),
    outputSchema: shape === 'list' ? z.object({ items: z.array(record) }) : record,
    execute({ slot }) {
      executions.push(slot);
      if (revoke) allowed = false;
      return { ...reads[slot], privateTag: 'must-never-cross' };
    },
  });
  const scripted = {
    async doGenerate(options) {
      const call = !requests.length && values.length > 0;
      requests.push(JSON.parse(JSON.stringify(options)));
      const content = call
        ? reads.map((_, slot) => ({
            type: 'tool-call',
            toolCallId: 'call' + slot,
            toolName: 'readMeasure',
            input: JSON.stringify({ slot }),
          }))
        : [{ type: 'text', text: 'done' }];
      return { content, finishReason: { unified: call ? 'tool-calls' : 'stop' }, warnings: [] };
    },
  };
  const agent = createAgent({ model: scripted, tools: { readMeasure }, plugins });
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
    reads.map((_, slot) => slot),
  );
  const saved = (await storage.load(result.threadId)).messages;
  assert.equal(saved[0].content, question);
  const tools = saved.at(-1).tools ?? [];
  // The SDK excludes non-portable integers from persisted read history.
  const portable = values.every(n => Math.abs(n) < 2 ** 53) ? reads : [];
  assert.deepEqual(
    tools.map(t => t.output),
    JSON.parse(JSON.stringify(portable)),
  );
  assert.doesNotMatch(JSON.stringify([requests, saved]), /must-never-cross/);
  const notes = [];
  for (const block of requests.at(-1).prompt.filter(v => v.role === 'tool')) {
    const output = block.content[0].output;
    if (output.type === 'json') continue;
    const [original, note, ...extra] = output.value.split('\n');
    assert.deepEqual(extra, []);
    assert.deepEqual(JSON.parse(original), projection ?? tools[notes.length].output);
    notes.push(JSON.parse(note).calculation);
  }
  return { requests, notes, saved, reads: executions.length, savedReads: tools.length };
}

export async function replay(byId) {
  await checkSiblings(byId);
  for (const plugin of byId.values()) await checkProjection(plugin);
  const all = {};
  for (const shape of ['single', 'record', 'list']) {
    const report = [];
    for (const row of cases) {
      const [id, , field, description, , expected] = row;
      const base = await journey(row, [], shape);
      assert.deepEqual(base.notes, []);
      for (const configuration of setups) {
        if (!configuration.length) continue;
        const result = await journey(
          row,
          configuration.map(key => byId.get(key)),
          shape,
        );
        let wanted = [];
        if (expected && configuration.includes(expected[0])) {
          const note = { plugin: expected[0], field, description };
          const facts = expected.slice(1);
          wanted = shape === 'list' ? [{ ...note, array: 'items', facts }] : facts.map(fact => ({ ...note, fact }));
        }
        assert.deepEqual(result.notes, wanted, id);
        assert.deepEqual(result.requests[0], base.requests[0], id);
        if (!wanted.length) assert.deepEqual(result.requests, base.requests, id);
        assert.deepEqual(result.saved, base.saved, id);
        report.push([id, configuration, result.notes, result.reads, result.requests.length, result.savedReads]);
      }
    }
    all[shape] = report;
  }
  const first = cases.find(row => row[4].length);
  await journey([...first.slice(0, 4), first[4].slice(0, 1), null], [...byId.values()], 'record', true);
  return all;
}

// Unknown output still reaches a trusted plugin. It cannot establish that
// a second lookup is irrelevant to an official calculator.
async function checkSiblings(byId) {
  for (const [id, question, field, description, kind, data, expected] of panel.siblings) {
    const same = z.object({ [field]: z.number().describe(description) });
    const schemas = { same, unknown: z.unknown(), json: z.json(), unrelated: z.object({ status: z.string() }) };
    function lookup(outputSchema, i) {
      return tool({ description: 'Read an item', inputSchema: z.object({}), outputSchema, execute: () => data[i] });
    }
    const tools = { first: lookup(same, 0), second: lookup(schemas[kind], 1) };
    const seen = [];
    const observer = {
      id: 'inspect-reads',
      hooks: {
        beforeGenerate({ getReads, step }) {
          if (step) seen.push(getReads().map(read => read.result));
        },
      },
    };
    const requests = [];
    const model = {
      async doGenerate({ prompt }) {
        requests.push(prompt);
        const content =
          requests.length === 1
            ? Object.keys(tools).map(toolName => ({
                type: 'tool-call',
                toolName,
                toolCallId: toolName,
                input: '{}',
              }))
            : [{ type: 'text', text: 'done' }];
        return { content };
      },
    };
    await createAgent({ model, tools, plugins: [byId.get(id), observer] }).run(question);
    assert.deepEqual(seen, [data], [id, kind].join(' '));
    const outputs = requests[1].filter(m => m.role === 'tool').map(m => m.content[0].output.value);
    assert.deepEqual(outputs, expected, [id, kind].join(' '));
  }
}

// The calculator must use the original values even when another plugin
// replaces them with product titles for the model.
async function checkProjection(plugin) {
  const row = cases.find(item => item[5]?.[0] === plugin.id);
  const baseline = await journey(row, [plugin], 'list');
  const titles = row[4].map((_, i) => 'Offer ' + i);
  const reviewed = [];
  const display = {
    id: 'titles',
    timeoutMs: 1000,
    hooks: {
      beforeGenerate({ step }) {
        if (step) return { replacements: [{ readIndex: 0, result: titles }] };
      },
      async afterGenerate({ text, getReads }) {
        if (!text) return;
        await Promise.resolve();
        reviewed.push(getReads()[0].result);
      },
    },
  };
  for (const order of [
    [display, plugin],
    [plugin, display],
  ]) {
    const result = await journey(row, order, 'list', false, titles);
    assert.deepEqual(result.notes, baseline.notes);
    assert.deepEqual(result.saved, baseline.saved);
    assert.deepEqual(reviewed.splice(0), [baseline.saved.at(-1).tools[0].output]);
  }
}
