import assert from 'node:assert/strict';
import { existsSync, globSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import test from 'node:test';
import { createAgent } from '@agent-inside/core';
import { offlineProvider } from '../examples/typescript/support/local-provider.mjs';
import { createMcpServer } from '@agent-inside/mcp';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { checkDocs, headings, pinDocs, prose } from '../scripts/package-docs.mjs';

test('local links in the guides resolve to files and headings in this checkout', () => {
  const missing = [];
  const guides = [
    '*.md',
    'docs/**/*.md',
    'sdk/typescript/*/README.md',
    'sdk/typescript/core/src/*.md',
    'examples/typescript/*/README.md',
    'test/README.md',
    'runtime/*.md',
    'sdk/python/README.md',
    'eval/turn/*.md',
  ];
  for (const file of globSync(guides)) {
    for (const [, link] of prose(file).matchAll(/\]\(([^\s)]+)\)/g)) {
      const repo = 'https://github.com/rdlabo-dev/agent-inside/';
      const local = [repo + 'blob/main/', repo + 'tree/main/'].find(prefix => link.startsWith(prefix));
      if (!local && /^\w+:/.test(link)) continue;
      const [path, fragment] = link.slice(local?.length ?? 0).split('#');
      const target = path ? resolve(local ? '.' : dirname(file), decodeURIComponent(path)) : file;
      if (
        !existsSync(target) ||
        (fragment && target.endsWith('.md') && !headings(target).has(decodeURIComponent(fragment)))
      )
        missing.push(file + ' → ' + link);
    }
  }
  assert.deepEqual(missing, []);
});

test('the first lookup in the README can be extended in place in both SDK guides', () => {
  function snippet(path, language) {
    return readFileSync(path, 'utf8')
      .split('```' + language + '\n')[1]
      .split('```')[0];
  }
  assert.equal(snippet('README.md', 'javascript'), snippet('docs/typescript/README.md', 'javascript'));
  assert.equal(snippet('README.md', 'python'), snippet('docs/python/README.md', 'python'));
});

function quickstart() {
  const example = file => readFileSync(file, 'utf8').split('```js\n')[1].split('```')[0];
  const guide = example('docs/typescript/README.md');
  assert.equal(example('sdk/typescript/core/README.md'), guide);
  return guide.replace(/from '([^']+)'/g, (_, name) => `from '${import.meta.resolve(name)}'`);
}

test('quickstart lookup agrees across direct calls, chat and MCP without a live model', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => {
    throw new Error('Unexpected network call');
  });
  const module = quickstart();
  const { tools } = await import('data:text/javascript,' + encodeURIComponent(module));
  const shared = module.replace('tables: tool({', 'tables: tool({ enabled:true, outputSchema:z.array(z.string()),');
  const { tools: granted } = await import('data:text/javascript,' + encodeURIComponent(shared));
  const mcp = createMcpServer({ name: 'restaurant', version: '1.0.0', tools: granted });
  const client = new Client({ name: 'test', version: '1' }, { versionNegotiation: { mode: { pin: '2026-07-28' } } });
  t.after(() => client.close());
  await client.connect(
    new StreamableHTTPClientTransport(new URL('https://booking.example.com/mcp'), {
      fetch: (url, init) => mcp.handle(new Request(url, init), { context: { userId: 'guest' } }),
    }),
  );
  assert.equal((await client.listTools()).tools[0].name, 'tables');
  const { question, followUp, lookups } = JSON.parse(
    readFileSync('test/fixtures/tool-contract/conversation.json', 'utf8'),
  );
  const prompts = [question, followUp];
  assert.equal(lookups.length, prompts.length);
  let index = 0;
  const provider = offlineProvider('tables', prompt => {
    const last = prompt.at(-1);
    if (last.role === 'tool') {
      const times = last.content[0].output.value;
      assert.deepEqual(times, lookups[index].times);
      return { type: 'text', text: times.join(' or ') };
    }
    return {
      type: 'tool-call',
      toolName: 'tables',
      toolCallId: crypto.randomUUID(),
      input: JSON.stringify({ guests: lookups[index].guests }),
    };
  });
  const thread = createAgent({ ...provider, tools }).thread();
  for (const { guests, times } of lookups) {
    const turn = await thread.run(prompts[index]);
    assert.equal(turn.finishReason, 'completed');
    assert.equal(turn.text, times.join(' or '));
    assert.deepEqual(await tools.tables({ guests }), times);
    const reply = await client.callTool({ name: 'tables', arguments: { guests } });
    assert.deepEqual(reply.structuredContent, times);
    index++;
  }
  assert.equal(fetch.mock.callCount(), 0);
});

test('failed authentication stops the quickstart before the follow-up', async t => {
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (_, { body }) => {
    requests.push(body);
    return Response.json({ error: { message: 'Unauthorized' } }, { status: 401 });
  });
  const source = quickstart()
    .replace('import.meta.main', 'true')
    .replace('process.env.OPENROUTER_API_KEY', "'test-key'")
    .replace('process.env.OPENROUTER_MODEL', "'test-model'");
  await assert.rejects(import('data:text/javascript,' + encodeURIComponent(source)), /error/);
  assert.ok(requests.some(body => body.includes('A table for four tonight?')));
  assert.ok(requests.every(body => !body.includes('For six?')));
});

function sharedGuides(language) {
  const platform = prose('docs/sdk-differences.md').split('## Platform-specific guides')[1] ?? '';
  return Array.from(globSync('docs/' + language + '/**/*.md'))
    .map(file => file.split('/').slice(2).join('/'))
    .filter(page => !page.startsWith('reference/'))
    .filter(page => !platform.includes('](' + language + '/' + page + ')'))
    .sort();
}

test('the task index links to both SDKs for every shared guide and provider index', () => {
  const rows = prose('docs/README.md')
    .split(/\r?\n/)
    .filter(row => row.startsWith('|') && row.includes(']('));
  assert.ok(rows.length);
  const pages = new Set();
  for (const row of rows) {
    const links = Array.from(row.matchAll(/\]\(([^)#]+)(?:#[^)]*)?\)/g), match => match[1]);
    const page = links[0]?.match(/^typescript\/(.+\.md)$/)?.[1];
    assert.ok(page, row);
    assert.deepEqual(links, ['typescript/' + page, 'python/' + page], row);
    pages.add(page);
  }
  for (const page of sharedGuides('python')) {
    if (!page.includes('/') || page === 'providers/README.md')
      assert.ok(pages.has(page), 'Missing from docs/README.md: ' + page);
  }
});

test('published package links follow the release tag and resolve in that checkout', () => {
  const root = 'https://github.com/rdlabo-dev/agent-inside/';
  const source = root + 'blob/main/README.md#documentation\n' + root + 'tree/main/docs/python/';
  const pinned = pinDocs(source, '1.2.3');
  assert.equal(pinned, source.replaceAll('/main/', '/v1.2.3/'));
  checkDocs(pinned, '1.2.3');
  assert.throws(() => checkDocs(source, '1.2.3'), /Unpinned/);
  assert.throws(() => checkDocs(pinned, '1.2.4'), /Unpinned/);
  assert.throws(() => checkDocs(pinned.replace('#documentation', '#first-conversation'), '1.2.3'), /Missing heading/);
  assert.throws(() => checkDocs(pinned.replace('docs/python/', 'docs/python.md'), '1.2.3'), /Missing package link/);
});

test('every SDK guide has a counterpart or an explicit platform-specific entry', () => {
  assert.deepEqual(sharedGuides('python'), sharedGuides('typescript'));
});

test('both API guides explain every Agent and Thread method in the generated contract', () => {
  const reference = readFileSync('docs/python/reference.md', 'utf8');
  assert.doesNotMatch(reference, /_runtime_reason|uuid.uuid4/);
  const result = reference.split('### `Result`\n')[1].split('\n### ')[0];
  assert.match(result, /run_id: str/);
  const tools = readFileSync('docs/typescript/reference/core/@agent-inside.core.tools.md', 'utf8');
  assert.doesNotMatch(tools, /\[boundTool\]|typeof bind/);
  const core = readFileSync('docs/typescript/reference/core/@agent-inside.core.md', 'utf8');
  assert.doesNotMatch(
    core,
    /\[(bind|readDefinition|actionDefinition|requiresContext|publicOutput|actionInput|readInput)\]/,
  );
  for (const owner of ['Agent', 'Thread']) {
    const section = reference.split('### `' + owner + '`\n')[1].split('\n### `')[0];
    const names = Array.from(section.matchAll(/^#### `(\w+)`/gm), m => m[1]);
    assert.ok(names.length);
    for (const language of ['typescript', 'python']) {
      const api = readFileSync('docs/' + language + '/api.md', 'utf8');
      for (const name of names) {
        const method = language === 'python' ? name : name.replace(/_(\w)/g, (_, c) => c.toUpperCase());
        const call = owner.toLowerCase() + '.' + method + '(';
        assert.ok(api.includes(call), language + ' missing ' + call);
      }
    }
  }
});
