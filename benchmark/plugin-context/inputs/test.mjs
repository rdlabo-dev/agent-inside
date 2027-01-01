import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { AgentError, createAgent, memoryStorage } from '@agent-inside/core';
import { z } from 'zod';
import { stock as original } from './stock.ts';
import { stock, shop, counter, requestStock } from './apps.ts';
import { adviseOnly, askOnLimit, hideRetry, preprocess, suggestion } from './controls.ts';
import data from './fixtures.json' with { type: 'json' };

const schemas = {};
const firstInputs = {};
const received = '在庫を確認しました。';
const unsupported = '在庫は99箱です。';
const version = JSON.parse(readFileSync('../node_modules/@agent-inside/core/package.json', 'utf8')).version;

function propose(args, i) {
  return { type: 'tool-call', toolName: 'stock', toolCallId: 'c' + i, input: JSON.stringify(args) };
}

function visibleReads(prompt) {
  return prompt.flatMap(m =>
    m.role === 'assistant' ? m.content.filter(p => p.type === 'tool-call').map(p => p.input) : [],
  );
}

async function replay(tool, key, storage, context) {
  let prior;
  const model = {
    async doGenerate({ prompt }) {
      prior = visibleReads(prompt);
      if (!context.allowed) {
        assert.equal(
          prompt.some(m => m.role === 'tool'),
          false,
        );
        assert.ok(!JSON.stringify(prompt).includes(String(data.stockCount)));
      }
      return { content: [{ type: 'text', text: '確認済みです。' }] };
    },
  };
  try {
    await createAgent({ model, tools: { stock: tool } }).run('直前に何を調べましたか？', {
      threadId: key,
      storage,
      context,
    });
  } catch (error) {
    if (context.allowed || !(error instanceof AgentError) || error.reason !== 'thread_conflict') throw error;
    assert.equal(prior, undefined);
    return error.reason;
  }
  return prior.map(args => args.quantity);
}

async function run(f) {
  const path = f.path ?? 'shared';
  const tool = path === 'shared' ? stock : path === 'preprocess' ? preprocess(data.selected) : original;
  const application = f.app === 'counter' ? counter : shop;
  const hosted = ['shared', 'guarded', 'once'].includes(path);
  const schemaKey = ['shared', 'preprocess'].includes(path) ? path : 'original';
  const finalText = f.model ? unsupported : received;
  const expectedStock =
    path === 'shared' ? { quantity: data.selected.quantity, count: data.stockCount } : data.stockCount;
  const storage = memoryStorage();
  const key = crypto.randomUUID();
  const calls = [],
    prompts = [],
    hooks = [],
    clicks = [];
  let checked = 0,
    manual = false;
  const context = {
    allowed: f.revoke !== 'before',
    selected: f.noChoice ? undefined : structuredClone(data.selected),
    accepts(value, expected) {
      checked++;
      if (f.revoke === 'policy') context.allowed = false;
      return application(value, expected);
    },
    count(order) {
      assert.equal(context.allowed, true, f.id);
      assert.deepEqual(order, data.selected, f.id);
      (manual ? clicks : calls).push(order.quantity);
      if (f.revoke === 'service') context.allowed = false;
      return f.stockCount ?? data.stockCount;
    },
  };
  const observer = {
    id: 'record-inputs',
    hooks: {
      beforeGenerate({ tools, getReads }) {
        const definition = tools.find(t => t.name === 'stock');
        if (definition) schemas[schemaKey] = definition.inputSchema.properties.quantity;
        hooks.push(getReads().map(r => r.args.quantity));
      },
    },
  };
  const plugins = [observer];
  if (path === 'hint' || path === 'hide') plugins.push(adviseOnly(path === 'hide'));
  if (path === 'guarded') plugins.push(hideRetry);
  const model = {
    async doGenerate({ prompt, tools }) {
      assert.ok(prompts.length < 3, f.id);
      const offered = tools.some(t => t.name === 'stock');
      const hinted = prompt[1].content[0].text.includes(suggestion);
      if (offered) {
        const definition = tools.find(t => t.name === 'stock');
        assert.deepEqual(definition.inputSchema.properties.quantity, schemas[schemaKey], f.id);
      }
      if (!prompts.length) firstInputs[f.id] = structuredClone({ prompt, tools });
      assert.equal(
        offered,
        path !== 'hide' && f.revoke !== 'before' && !((f.model === 'insist' || path === 'once') && prompts.length > 0),
        f.id,
      );
      assert.equal(hinted, path === 'hint' || path === 'hide', f.id);
      const replayed = visibleReads(prompt).map(args => args.quantity);
      const diagnostic = prompt[0].content.includes('Wrong type: quantity');
      prompts.push({ offered, hinted, replayed, diagnostic });
      if (f.revoke === 'model') context.allowed = false;
      if (f.model === 'skip') return { content: [{ type: 'text', text: finalText }] };
      if (prompts.length === 1) return { content: (f.proposals ?? [data.submitted]).map(propose) };
      if (prompts.length === 2 && f.retryWith) return { content: [propose(f.retryWith, 0)] };
      return { content: [{ type: 'text', text: finalText }] };
    },
  };
  const limits = f.maxSteps === undefined ? undefined : { maxSteps: f.maxSteps };
  const invoke = async proof => {
    const agent = createAgent({
      model,
      tools: { stock: tool },
      plugins: proof ? [...plugins, proof] : plugins,
      limits,
    });
    const result = await agent.run(data.question, { context, storage, newThreadId: key });
    assert.equal(result.status, 'completed');
    assert.equal(result.usage.requests, prompts.length);
    assert.equal(result.output, finalText);
    if (f.revoke === 'view') context.allowed = false;
  };
  let outcome,
    visible = null;
  try {
    if (hosted) {
      const view = await requestStock(context, path === 'once' ? proof => askOnLimit(() => invoke(proof)) : invoke);
      outcome = view.kind;
      visible = view;
      if (outcome === 'ask') assert.deepEqual(view, { kind: 'ask', question: '商品・単位・数量を確認してください。' });
      if (outcome === 'locked') assert.deepEqual(view, { kind: 'locked' });
      if (outcome === 'answer') assert.deepEqual(view, { kind: 'answer', stock: expectedStock });
    } else {
      await invoke();
      outcome = path === 'hide' ? 'unverified' : 'answer';
    }
  } catch (error) {
    if (error instanceof AgentError && error.reason === 'max_steps') outcome = 'max_steps';
    else if (error instanceof Error && error.message === 'Access denied') outcome = 'denied';
    else if (error instanceof z.ZodError && f.stockCount < 0) outcome = 'invalid-output';
    else throw error;
  }
  assert.equal(outcome, f.outcome, f.id);
  assert.equal(prompts.length, f.requests, f.id);
  assert.deepEqual(calls, f.reads, f.id);
  const saved = await storage.load(key);
  const records = saved?.messages.at(-1).tools ?? [];
  assert.equal(!!saved, f.stored ?? ['answer', 'unverified'].includes(outcome), f.id);
  if (saved) assert.equal(saved.messages.at(-1).content, finalText, f.id);
  assert.deepEqual(
    records.map(r => r.input.quantity),
    f.saved,
    f.id,
  );
  for (const r of records) {
    assert.equal(r.toolId, tool.id, f.id);
    assert.deepEqual(r.input, { ...data.selected, quantity: r.input.quantity }, f.id);
    assert.deepEqual(r.output, expectedStock, f.id);
  }
  const sent = prompts.flatMap(p => p.replayed);
  assert.deepEqual(sent, path === 'preprocess' ? [data.submitted.quantity] : f.saved, f.id);
  assert.deepEqual(hooks.flat(), f.saved, f.id);
  assert.equal(prompts.filter(p => p.diagnostic).length, f.quantityDiagnostics ?? 0, f.id);
  if (f.revoke === 'policy') assert.equal(checked, 1);
  const row = {
    id: f.id,
    outcome,
    visible,
    storedText: saved?.messages.at(-1)?.content ?? null,
    requests: prompts.length,
    policyChecks: checked,
    inventory: calls,
    modelInputs: sent,
    pluginInputs: hooks.flat(),
    stored: !!saved,
    saved: records.map(r => r.input.quantity),
    savedOutputs: records.map(r => r.output),
    offeredByRequest: prompts.map(p => p.offered),
    quantityDiagnostics: prompts.filter(p => p.diagnostic).length,
  };
  if (f.followup) {
    row.next = await replay(tool, key, storage, context);
    context.allowed = false;
    row.revoked = await replay(tool, key, storage, context);
    assert.deepEqual(row.next, f.saved, f.id);
    assert.equal(row.revoked, 'thread_conflict', f.id);
    assert.deepEqual(calls, f.reads, f.id);
  }
  if (f.click) {
    assert.equal(outcome, 'ask');
    assert.equal(saved, undefined);
    manual = true;
    context.allowed = f.click === 'read';
    const selected = structuredClone(data.selected);
    if (context.allowed) assert.equal(await original(selected, { context }), data.stockCount);
    else await assert.rejects(original(selected, { context }), /Access denied/);
    assert.deepEqual(clicks, context.allowed ? [selected.quantity] : []);
    row.afterClick = clicks;
    assert.equal(await storage.load(key), undefined);
  }
  return row;
}

const rows = [];
for (const f of data.cases) rows.push(await run(f));
assert.deepEqual(firstInputs.shop, firstInputs.counter);
assert.deepEqual(firstInputs['original-strict'], firstInputs['original-guarded']);
assert.deepEqual(firstInputs['original-strict'], firstInputs['original-once']);
assert.notDeepEqual(firstInputs.shop.tools, firstInputs['original-strict'].tools);
console.log(JSON.stringify({ version, schemas, rows }));
