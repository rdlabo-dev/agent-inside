import { bookingTests } from './booking.test.js';
import { loadPyodide } from 'pyodide';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pythonRuntime, localPythonSession } from './python-node.js';
import { inspect, inspectDefinitions } from './src/trace.ts';
import { demoSession, demos } from './demos.js';
import { limits } from './run.js';

// Pyodide cancels the asyncio handle but leaves the JS deadline scheduled.
// Only release those timers after the test finishes. WebLoop subtracts the
// elapsed fraction of a millisecond before scheduling the callback.
function trackDeadlines(t) {
  const timers = t.mock.method(globalThis, 'setTimeout');
  t.after(() => {
    for (const {
      arguments: [, delay],
      result,
    } of timers.mock.calls) {
      if (Math.ceil(delay) === limits.timeoutMs) result.unref();
    }
  });
}

const py = await loadPyodide();
const create = await pythonRuntime(py);

test('Python usage outside the shared integer range stays unknown in Wasm', () => {
  py.runPython(`
from agent_inside._limits import usage

assert usage(2**53 - 1, 0) == 2**53 - 1
assert usage(2**53 - 1, 1) is None
assert usage(0, 2**53) is None
assert usage(0, 10**400) is None
`);
});

test('Python can recover a first reply by its caller-supplied thread ID in Wasm', async () => {
  await py.runPythonAsync(`
from agent_inside import Agent, memory_storage
from types import SimpleNamespace
from uuid import uuid4

async def recover():
    storage = memory_storage()
    key = str(uuid4())
    agent = Agent(SimpleNamespace(generate=lambda *args, **kwargs: {"text": "Available"}))
    await agent.run("Any tables?", new_thread_id=key, storage=storage)
    assert (await agent.restore(key, storage=storage)).output == "Available"

await recover()
`);
});

test('Python MCP preview includes the output shape and hides disabled reads', async () => {
  const definitions = JSON.parse(
    await py.runPythonAsync(`
import types, sys
from agent_inside import Agent, tool

@tool(enabled=True)
def report() -> str:
    """Read the report."""
    return "report"

@tool(enabled=False)
def private() -> str:
    """Read the private report."""
    return "private"

sys.modules["paged"] = types.SimpleNamespace(tools=[report, private])
session = Session("paged")
session.agent = Agent(session, tools=[report, private])
await session.definitions()
`),
  );
  assert.deepEqual(
    definitions.map(tool => tool.name),
    ['report'],
  );
  assert.equal(definitions[0].outputSchema.properties.result.type, 'string');
});

test('Python SDK runs the displayed reads, typed outputs and reviews in WASM', async t => {
  trackDeadlines(t);
  for (const [id, question, result] of [
    ['restaurant', '4 guests', ['7 pm', '8 pm']],
    ['inventory', 'Red', { count: 12 }],
    ['inventory', 'Blue', { count: 8 }],
    ['shared', 'Shortage blue', { sku: 'blue', missing: 12 }],
    ['shared', 'missing', { sku: 'missing', count: 0 }],
  ]) {
    const { source } = demos[id];
    const call = demos[id].parse(question);
    const session = create(source);
    try {
      const trace = JSON.parse(await session.ask(question, JSON.stringify(call)));
      assert.deepEqual(trace.result, result);
      assert.equal(trace.finishReason, 'completed');
      assert.deepEqual(trace.args, call.args);
      assert.deepEqual(
        trace.reviews.map(r => r.decision),
        id === 'restaurant' ? ['accept', 'accept'] : ['accept'],
      );
      assert.ok(inspect(trace, 'Reviewer').rows[0][1].includes(call.name));
      assert.ok(trace.events.some(e => e.type === 'tool.completed'));
      if (source === 'tables')
        assert.ok(
          inspectDefinitions(JSON.parse(await session.definitions())).tools.some(
            tool => tool.output === 'result · string[]',
          ),
        );
    } finally {
      session.destroy();
    }
  }
});

test('Python walkthrough keeps history, rejects blue and stops before writing or spending', async t => {
  trackDeadlines(t);
  const session = create('walkthrough');
  const { ask } = demoSession(demos.walkthrough, null, async (question, call) =>
    JSON.parse(await session.ask(question, JSON.stringify(call))),
  );
  try {
    assert.equal(await ask('Use six'), null);
    const first = await ask('Check red');
    assert.deepEqual(
      first.reviews.map(r => r.decision),
      ['arguments', 'accept', 'accept'],
    );
    assert.equal(first.events.filter(e => e.type === 'tool.completed').length, 1);
    const eventTypes = first.events.map(e => e.type);
    const readStarted = eventTypes.indexOf('read.started');
    assert.ok(readStarted >= 0);
    assert.ok(readStarted < eventTypes.indexOf('tool.completed'));
    assert.equal(first.usage.total_tokens, 24);
    assert.equal(first.events.at(-1).totalTokens, 24);
    assert.ok(first.events.at(-1).durationMs >= 0);
    const fresh = create('walkthrough');
    try {
      const followUp = { ...demos.walkthrough.parse('Use six'), stockAnswer: first.answer };
      await assert.rejects(fresh.ask('Use six', JSON.stringify(followUp)), /Missing history/);
    } finally {
      fresh.destroy();
    }
    assert.match((await ask('Use six')).answer, /Six bottles/);
    assert.match((await ask('Cases')).answer, /Two cases/);
    const preview = await ask('Preview');
    assert.match(preview.answer, /11 bottles/);
    assert.equal('revision' in preview.result, false);
    assert.doesNotMatch(await session.definitions(), /estimate/);
    const reserve = await ask('Reserve');
    assert.equal(reserve.finishReason, 'pending');
    assert.equal(reserve.result.changes.available.after, preview.result.available);
    assert.match(reserve.answer, /from 12 to 11 bottles.*Reserve one red bottle\?.*No action taken/);
    assert.ok(!reserve.events.some(e => e.type === 'tool.completed'));
    assert.equal(await ask('Preview'), null);
    assert.equal((await ask('Decline')).answer, 'Action declined.');
    assert.match((await ask('Use six')).answer, /Six bottles/);
    const empty = await ask('Budget');
    assert.equal(empty.finishReason, 'limit');
    assert.equal(empty.usage.total_tokens, 0);
  } finally {
    session.destroy();
  }
});

test('Python live bridge uses SDK-selected tools, evidence and review criteria', async t => {
  trackDeadlines(t);
  let calls = 0,
    reviews = 0;
  const provider = {
    provider: 'fixture',
    specificationVersion: 'v4',
    modelId: 'fixture',
    supportedUrls: {},
    async doGenerate({ tools, prompt }) {
      if (!tools) {
        reviews++;
        assert.match(JSON.stringify(prompt), /proposal/);
        return {
          content: [{ type: 'text', text: 'accept' }],
          usage: { inputTokens: { total: 1 }, outputTokens: { total: 0 } },
        };
      }
      calls++;
      assert.equal(tools[0].name, 'stock');
      const done = calls === 2;
      if (done) assert.match(JSON.stringify(prompt), /count.*12/);
      return {
        content: [
          done
            ? { type: 'text', text: 'Twelve.' }
            : { type: 'tool-call', toolCallId: '1', toolName: 'stock', input: '{"sku":"red"}' },
        ],
        finishReason: { unified: done ? 'stop' : 'tool-calls' },
        warnings: [],
        usage: { inputTokens: { total: 5 }, outputTokens: { total: 2 } },
      };
    },
  };
  const session = await localPythonSession('inventory', provider);
  try {
    assert.equal(calls, 0);
    const result = await session.ask('在庫を調べてください');
    assert.equal(result.answer, 'Twelve.');
    assert.equal(calls, 2);
    assert.equal(reviews, 1);
    assert.equal(result.usage.total_tokens, 15);
  } finally {
    session.close();
  }
});

bookingTests(t => {
  const session = create('tables');
  t.after(() => session.destroy());
  return demoSession(demos.restaurant, null, async (question, call) =>
    JSON.parse(await session.ask(question, JSON.stringify(call))),
  );
});

test('live Python Restaurant only offers table lookup to the model', async t => {
  trackDeadlines(t);
  const session = create('tables', async () => JSON.stringify({ value: { text: 'No action.' }, tokens: 1 }));
  t.after(() => session.destroy());
  const trace = JSON.parse(await session.ask('Change my booking to four.'));
  assert.deepEqual(
    trace.model.map(tool => tool.name),
    ['tables'],
  );
});
