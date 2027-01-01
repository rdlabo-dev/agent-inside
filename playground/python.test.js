import { bookingTests } from './booking.test.js';
import { readFile } from 'node:fs/promises';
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

test('Python plugins follow the installed SDK contract in Wasm', async () => {
  for (const file of ['plugins.py', 'plugins.json', 'read-facts.json'])
    py.FS.writeFile(file, await readFile(new URL('../test/' + file, import.meta.url), 'utf8'));
  await py.runPythonAsync('import plugins\nawait plugins.main()');
});

test('Python invokes hooks once per inference when the final request drops a large schema', async () => {
  await py.runPythonAsync(`
from agent_inside import Agent, AgentHooks, AgentPlugin, tool
from pydantic import Field
from types import SimpleNamespace
from typing import Annotated

async def check_compact_reply():
    content = 'y' * 7000
    label = 'x' * 60000

    @tool()
    def get_text() -> Annotated[str, Field(description=label)]:
        """Look up the selected text."""
        return content

    steps, requests = [], []

    def prepare(ctx):
        steps.append((ctx.step, ctx.answer_only))
        return {"context": "Check the selected text."}

    def generate(question, *, tools, system, history):
        requests.append((question, tools, system, history))
        if not history:
            return {"calls": [{"name": "get_text", "args": {}}]}
        return {"text": "done"}

    plugin = AgentPlugin(id="hint", hooks=AgentHooks(before_generate=prepare))
    agent = Agent(SimpleNamespace(generate=generate), tools=[get_text], plugins=[plugin], limits={"max_steps": 1})
    assert (await agent.run("Read this text.")).output == "done"
    assert steps == [(0, False), (1, True)]
    assert len(requests) == 2
    question, tools, system, history = requests[-1]
    assert "Check the selected text." in question
    assert not tools and label not in system
    assert history[0]["result"] == content

await check_compact_reply()
`);
});

test('Python reviews repaired arguments before executing a lookup in Wasm', async () => {
  await py.runPythonAsync(`
from agent_inside import Agent, AgentHooks, AgentPlugin, tool
from types import SimpleNamespace

async def check_review():
    seen, executed = [], []

    @tool()
    def stock(quantity: int) -> int:
        """Check the requested quantity."""
        executed.append(quantity)
        return quantity

    def generate(question, *, tools, system, history):
        if history:
            return {"text": "done"}
        quantity = 4 if seen else "3"
        return {"calls": [{"name": "stock", "args": {"quantity": quantity}}]}

    def review(ctx):
        if ctx.calls:
            value = ctx.calls[0]["args"]["quantity"]
            seen.append(value)
            if value != 4:
                return {"retry": {"feedback": "Check the requested quantity."}}

    hooks = AgentHooks(after_generate=review, on_validation_error=lambda ctx: {"args": {"quantity": 3}})
    plugin = AgentPlugin(id="quantity", hooks=hooks)
    agent = Agent(SimpleNamespace(generate=generate), tools=[stock], plugins=[plugin])
    assert (await agent.run("Check four items.")).output == "done"
    assert seen == [3, 4]
    assert executed == [4]

await check_review()
`);
});

test('Python usage outside the shared integer range stays unknown in Wasm', () => {
  py.runPython(`
from agent_inside._limits import usage

assert usage(2**53 - 1, 0) == 2**53 - 1
assert usage(2**53 - 1, 1) is None
assert usage(0, 2**53) is None
assert usage(0, 10**400) is None
`);
});

test('Python validates numeric choices in Wasm', async () => {
  await py.runPythonAsync(`
from agent_inside import Agent, AgentError, tool
from pydantic import BaseModel
from types import SimpleNamespace
from typing import Literal

async def check_guests():
    type Count = Literal[1, 2]

    class Party(BaseModel):
        guests: Count
        minimum: Count = 1

    class Booking(BaseModel):
        party: Party

    seen = []

    @tool()
    def seats(booking: Booking) -> int:
        """Check available seats."""
        seen.append(booking.party.guests)
        return booking.party.guests

    def generate(*args, history, **kwargs):
        if history:
            return {"text": "Available"}
        booking = {"party": {"guests": value}}
        return {"calls": [{"name": "seats", "args": {"booking": booking}}]}

    agent = Agent(SimpleNamespace(generate=generate), tools=[seats], limits={"max_steps": 2})
    value = True
    try:
        await agent.run("Check seats")
    except AgentError:
        pass
    assert not seen
    value = 1
    assert (await agent.run("Check seats")).output == "Available"
    assert seen == [1]

await check_guests()
`);
});

test('Python keeps the most specific booking through approval in Wasm', async () => {
  await py.runPythonAsync(`
from agent_inside import Agent, memory_storage, tool
from pydantic import BaseModel
from types import SimpleNamespace
from typing import Literal

async def reserve_seat(seat_type):
    class Party(BaseModel):
        name: str

    class Reserved(Party):
        seat: seat_type

    writes = []

    def preview(booking, **kwargs):
        return {"revision": "1", "summary": "Reserve?", "changes": {"seat": getattr(booking, "seat", None)}}

    @tool(id="reserve", preview=preview)
    def reserve(booking: Party | Reserved, prices: dict[str, int]) -> str:
        """Reserve a seat."""
        writes.append(booking)
        return "Reserved"

    args = {"booking": {"name": "Sam", "seat": 2}, "prices": {"adult": 1}}
    model = SimpleNamespace(generate=lambda *a, **kw: {"calls": [{"name": "reserve", "args": args}]})
    agent = Agent(model, tools=[reserve], version="1")
    storage = memory_storage()
    offer = await agent.run("Reserve seat 2", storage=storage)
    assert offer.changes == {"seat": 2} and not writes
    await agent.run(action="approve", action_id=offer.action_id, storage=storage)
    assert writes == [Reserved(name="Sam", seat=2)]

await reserve_seat(int)
await reserve_seat(Literal[1, 2])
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

test('Python SDK runs the displayed reads and typed outputs in WASM', async t => {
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
      assert.equal(trace.usage.total_tokens, 14);
      assert.ok(inspect(trace, 'Model').tools.some(tool => tool.name === call.name));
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

test('Python walkthrough keeps history, corrects a missing SKU and stops before writing or spending', async t => {
  trackDeadlines(t);
  const session = create('walkthrough');
  const { ask } = demoSession(demos.walkthrough, null, async (question, call) =>
    JSON.parse(await session.ask(question, JSON.stringify(call))),
  );
  try {
    assert.equal(await ask('Use six'), null);
    const first = await ask('Check red');
    assert.deepEqual(first.args, { sku: 'red' });
    assert.deepEqual(
      first.events.slice(0, 3).map(event => event.type),
      ['generate.started', 'generate.started', 'read.started'],
    );
    assert.equal(first.events.filter(e => e.type === 'tool.completed').length, 1);
    const eventTypes = first.events.map(e => e.type);
    const readStarted = eventTypes.indexOf('read.started');
    assert.ok(readStarted >= 0);
    assert.ok(readStarted < eventTypes.indexOf('tool.completed'));
    assert.equal(first.usage.total_tokens, 21);
    assert.equal(first.events.at(-1).totalTokens, 21);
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

test('Python live bridge uses SDK-selected tools and evidence', async t => {
  trackDeadlines(t);
  let calls = 0;
  const provider = {
    provider: 'fixture',
    specificationVersion: 'v4',
    modelId: 'fixture',
    supportedUrls: {},
    async doGenerate({ tools, prompt }) {
      calls++;
      assert.equal(tools[0].name, 'stock');
      const done = calls === 2;
      if (done) assert.match(JSON.stringify(prompt), /count.*12/);
      return {
        content: [
          { type: 'text', text: 'Checking stock.', providerMetadata: { openai: { phase: 'commentary' } } },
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
    assert.deepEqual(result.args, { sku: 'red' });
    assert.equal(result.usage.total_tokens, 14);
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
