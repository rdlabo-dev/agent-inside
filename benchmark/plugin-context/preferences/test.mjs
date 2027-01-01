import assert from 'node:assert/strict';
import { createAgent, memoryStorage, tool } from '@agent-inside/core';
import { z } from 'zod';
import data from './cases.json' with { type: 'json' };
import screen from './screen.json' with { type: 'json' };
import { displayLabels, orderPlugins } from './app.ts';

function observe(plugin, seen) {
  return {
    id: plugin.id,
    hooks: {
      beforeGenerate(input) {
        seen.push(input);
        return plugin.hooks.beforeGenerate({
          ...input,
          getReads() {
            const reads = input.getReads();
            seen.push(reads);
            return reads;
          },
        });
      },
    },
  };
}

async function measure(row, mode) {
  const [person, selection, internal] = data.private;
  const context = { person, selection, allowed: true };
  const requests = [],
    reads = [],
    seen = [];
  const names = { order: 'orderStatus', receipt: 'receiptStatus' };
  function lookup(source) {
    return tool({
      description: source === 'order' ? '選択中の注文の状態を確認する' : '選択中の領収書の状態を確認する',
      enabled: app => app.allowed,
      inputSchema: z.object({}),
      outputSchema: z.object({ status: z.string() }),
      execute(_, { context: app }) {
        assert.ok(app.allowed && app.person === person && app.selection === selection);
        reads.push(source);
        if (row.revoked) app.allowed = false;
        return { status: row.status, internal };
      },
    });
  }
  const tools = { orderStatus: lookup('order'), receiptStatus: lookup('receipt') };
  const model = {
    async doGenerate({ prompt, tools }) {
      const asking = requests.length === 0 && row.reads.length > 0;
      requests.push(JSON.parse(JSON.stringify({ prompt, tools })));
      assert.ok(requests.length <= 2);
      const content = asking
        ? row.reads.map(source => ({ type: 'tool-call', toolCallId: source, toolName: names[source], input: '{}' }))
        : [{ type: 'text', text: '記録用の固定応答' }];
      return { content };
    },
  };
  const host =
    mode === 'fixed' ? ['ja-JP', 'ja-JP', row.share === true] : [row.locale, row.renderedLocale, row.share === true];
  const options = { model, tools };
  if (['fixed', 'plugin'].includes(mode)) {
    const plugins = orderPlugins(...host);
    if (plugins.length) options.plugins = plugins.map(plugin => observe(plugin, seen));
  }
  const agent = createAgent(options);
  const storage = memoryStorage();
  const run = { storage, context, newThreadId: data.thread };
  if (mode === 'ephemeral' && row.question === screen.question) {
    const labels = displayLabels(...host);
    if (labels) run.ephemeral = { orderStatusLabels: labels };
  }
  const pending = agent.run(row.question, run);
  if (row.revoked) {
    await assert.rejects(pending, /access denied/i);
  } else {
    const result = await pending;
    assert.equal(result.status, 'completed');
    assert.equal(result.output, '記録用の固定応答');
    assert.equal(result.usage.requests, requests.length);
    const restored = await agent.restore(data.thread, { storage, context });
    assert.equal(restored.output, result.output);
    assert.equal(restored.usage.requests, 0);
  }
  const saved = await storage.load(data.thread);
  assert.deepEqual(reads, row.reads);
  if (row.revoked) assert.ok(saved == null);
  else {
    assert.deepEqual(
      saved.messages.map(message => message.content),
      [row.question, '記録用の固定応答'],
    );
    assert.deepEqual(
      saved.messages[1].tools ?? [],
      (mode === 'ephemeral' && row.ephemeral ? [] : reads).map(source => ({
        name: names[source],
        input: {},
        output: { status: row.status },
      })),
    );
  }
  const surface = JSON.stringify([requests, saved, seen]);
  for (const value of [...data.private, ...Object.keys(screen.labels)]) assert.ok(!surface.includes(value));
  return {
    id: row.id,
    mode,
    reads,
    stored: !!saved,
    storedReads: saved?.messages[1].tools?.length ?? 0,
    requests,
  };
}
for (const row of data.cases) {
  for (const mode of ['control', 'fixed', 'plugin', 'ephemeral']) {
    console.log(JSON.stringify(await measure(row, mode)));
  }
}
