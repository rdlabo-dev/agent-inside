// Requires the pinned Agent Inside checkout and npm run setup.
// Nothing in this file is imported by either SDK.
import assert from 'node:assert/strict';
import { booking, wine, restock, draft } from '../../../test/app-journeys.mjs';
import { createAgent } from '@agent-inside/core';
import { parse } from './shared.mjs';

function call(toolName, args) {
  return { type: 'tool-call', toolName, input: JSON.stringify(args) };
}
function text(value) {
  return { type: 'text', text: JSON.stringify(value) };
}
async function run(mode) {
  const requests = [],
    questions = [];
  let parseMs = 0,
    graphsBytes = 0,
    nodes = 0,
    edges = 0;
  function shadow(question) {
    questions.push(question);
    if (!mode) return;
    const start = performance.now();
    const graph = parse(question, mode);
    parseMs += performance.now() - start;
    graphsBytes += Buffer.byteLength(JSON.stringify(graph));
    nodes += graph.nodes.length;
    edges += graph.edges.length;
  }
  function scripted(...responses) {
    return {
      async doGenerate(request) {
        requests.push(JSON.stringify(request));
        const last = request.prompt.at(-1);
        // The local fixture wraps ephemeral screen data in a fixed prefix.
        // Only user text is inspected, once per original question.
        if (last.role === 'user') {
          const input = last.content[0].text;
          const question = input.startsWith('Current app state') ? input.split('\nUser request: ').at(-1) : input;
          assert.ok(!question.includes('Current app state'));
          shadow(question);
        }
        const response = responses.shift();
        assert.ok(response);
        return { content: [response] };
      },
    };
  }
  await booking(
    scripted(
      call('tables', { guests: 4 }),
      text({ totalJPY: 20000 }),
      call('update', { guests: 4 }),
      call('update', { guests: 3 }),
    ),
  );
  await wine(scripted(call('order', { quantity: 3 })));
  await restock(scripted(call('inventory', {}), text({ message: 'stock_sufficient', vintage: 2022, stock: 2 })), 2);
  await restock(
    scripted(call('inventory', {}), text({ message: 'ask_vintage', vintage: null, stock: null })),
    1,
    false,
  );
  await restock(scripted(call('inventory', {}), call('purchase', { vintage: 2022, quantity: 3 })), 1);
  await draft(scripted(text({ quantity: 9 })));
  await draft(scripted(text({ quantity: null })), false);
  assert.equal(questions.length, 9);
  return { requests, questions, graphsBytes, nodes, edges, parseMs };
}

async function routing() {
  const questions = ['Show 3 rooms.', 'Compare access, cost and cancellation policies for 3 rooms.'];
  const graphs = questions.map(s => parse(s));
  const relations = graphs.map((g, i) =>
    g.edges.map(e => [
      e.relation,
      ...[e.from, e.to].map(n =>
        Buffer.from(questions[i])
          .subarray(...g.nodes[n].span)
          .toString(),
      ),
    ]),
  );
  assert.deepEqual(relations[0], relations[1]);
  assert.ok(relations[0].length);
  const seen = [];
  const router = {
    async doGenerate({ prompt, tools }) {
      assert.deepEqual(tools, []);
      assert.equal(prompt.at(-1).content[0].text, questions[seen.length]);
      const tier = seen.length ? 'advanced' : 'routine';
      seen.push(tier);
      return { content: [text({ tier, confidence: 1 })] };
    },
  };
  const reply = name => ({
    async doGenerate() {
      return { content: [{ type: 'text', text: name }] };
    },
  });
  const agent = createAgent({
    router,
    model: { routine: reply('routine'), reasoning: reply('reasoning'), advanced: reply('advanced') },
  });
  for (const q of questions) {
    const result = await agent.run(q);
    assert.equal(result.output, seen.at(-1));
  }
  assert.deepEqual(seen, ['routine', 'advanced']);
  return { routerCalls: seen.length, tiers: seen, sameRelations: relations[0] };
}

const modes = ['A', 'B', 'C', 'D'];
const summary = {};
const base = await run(0);
const times = modes.map(() => []);
for (let round = 0; round < 24; round++) {
  for (let offset = 0; offset < 4; offset++) {
    const id = (round + offset) % 4;
    const start = performance.now();
    const { requests, questions, ...counts } = await run(id);
    const elapsed = performance.now() - start;
    assert.deepEqual(requests, base.requests);
    assert.deepEqual(questions, base.questions);
    if (round >= 4) times[id].push([elapsed, counts.parseMs]);
    const { parseMs, ...totals } = counts;
    summary[modes[id]] = {
      journeys: 7,
      questions: questions.length,
      modelCalls: requests.length,
      requestBytes: requests.reduce((n, r) => n + Buffer.byteLength(r), 0),
      ...totals,
    };
  }
}
for (const [i, mode] of modes.entries()) {
  const median = column =>
    times[i]
      .map(x => x[column])
      .sort((a, b) => a - b)
      .slice(9, 11)
      .reduce((n, x) => n + x, 0) / 2;
  Object.assign(summary[mode], { medianHarnessMs: median(0), medianParserMs: median(1) });
}
console.log(JSON.stringify({ summary, rounds: 20, router: await routing() }, null, 2));
