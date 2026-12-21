import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { build } from 'esbuild';
import { gzipSync } from 'node:zlib';
import { checkAuthBundle, checkWorker } from './worker-consumer.mjs';
import { checkPackage, packWorkspaces, pinned } from './packages.mjs';

// The consumer must resolve only the installed tarballs and their declared dependencies.
const root = mkdtempSync(join(tmpdir(), 'agent-inside-'));
function compile(cwd, ...flags) {
  execFileSync(
    process.execPath,
    [resolve('node_modules/typescript/bin/tsc'), '--strict', '--module', 'nodenext', '--target', 'es2022', ...flags],
    { cwd, stdio: 'inherit' },
  );
}

// Exercise both type and value exports from the installed package. A missing
// peer must not be hidden by skipLibCheck or by the checkout's node_modules.
function checkToolContract(cwd, sdk) {
  const fixture = sdk
    ? `
    import { tool as sdkTool } from 'ai';
    const foreign = sdkTool({ description: 'Stock', inputSchema, execute: () => 1 });
    let rejected = false;
    try {
      // @ts-expect-error An SDK tool cannot be registered as a portable tool.
      bindTools({ foreign });
    } catch (error) {
      if (!(error instanceof TypeError)) throw error;
      rejected = true;
    }
    if (!rejected) throw Error('SDK tool accepted');
  `
    : `
    let writes = 0;
    export const catalog = {reserve: tool({
          kind: ToolKind.Action, description: 'Reserve', inputSchema,
          approval: 'not_required',
          preview: ({ sku }) => ({ revision: 'v1', summary: 'Reserve ' + sku, changes: { sku: { after: sku } } }),
          execute({ sku }, { expectedVersion }) {
            if (expectedVersion !== 'v1' || sku !== 'red') throw Error('Wrong version or input');
            writes++;
          },
        })};
    export const tools = bindTools(catalog, {preview:true});
    const {hash} = await tools.reserve.preview({sku:"red"});
    await tools.reserve({sku:"red"},{hash});
    if (writes !== 1) throw Error('Expected one write');
  `;
  writeFileSync(
    join(cwd, 'contract.mts'),
    `
    import { ToolKind, tool } from '@agent-inside/core';
    import { bindTools } from '@agent-inside/core/tools';
    import { z } from 'zod';
    const inputSchema = z.object({ sku: z.string() });
  ` + fixture,
  );
  compile(
    cwd,
    ...(sdk ? [] : ['--exactOptionalPropertyTypes', '--declaration']),
    '--skipLibCheck',
    'false',
    'contract.mts',
  );
  if (!sdk) {
    execFileSync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        "import assert from 'node:assert/strict'; assert.throws(() => import.meta.resolve('ai'), { code: 'ERR_MODULE_NOT_FOUND' });",
      ],
      { cwd },
    );
    assert.doesNotMatch(
      readFileSync(join(cwd, 'contract.d.mts'), 'utf8'),
      /['"](?:ai|@ai-sdk)(?:\/|['"])|core\/dist\//,
    );
  }
  execFileSync(process.execPath, ['contract.mjs'], { cwd, stdio: 'inherit' });
}

// Follow static imports only. Approval and large pages may load Wasm later.
async function checkInitialLoad(cwd, entry, target) {
  const { metafile, outputFiles } = await build({
    absWorkingDir: cwd,
    entryPoints: [entry + '.mts'],
    platform: target === 'workerd' ? 'neutral' : target,
    conditions: target === 'workerd' ? ['workerd'] : [],
    external: ['*.wasm', 'ai', 'zod', '@ai-sdk/*'],
    bundle: true,
    format: 'esm',
    splitting: true,
    minify: true,
    outdir: 'out',
    metafile: true,
    write: false,
  });
  const initial = new Set(['out/' + entry + '.js']);
  for (const path of initial) {
    const { inputs, imports } = metafile.outputs[path];
    assert.ok(
      !Object.keys(inputs).some(file => file.endsWith('/embedded.js') || file.endsWith('.wasm')),
      entry + ' loaded the turn runtime on ' + target,
    );
    for (const dep of imports) {
      if (dep.kind !== 'import-statement') continue;
      assert.ok(!dep.external, entry + ' requires ' + dep.path);
      initial.add(dep.path);
    }
  }
  let total = 0,
    eager = 0;
  for (const file of outputFiles) {
    const size = gzipSync(file.contents).length;
    total += size;
    if (initial.has('out/' + basename(file.path))) eager += size;
  }
  assert.ok(eager > 0);
  console.log(target, entry, 'gzip JS bytes (initial / total)', eager, total);
}

const consumers = {
  client: {
    packages: ['core'],
    peers: [],
    entries: ['', '/server', '/client', '/provider', '/tools', '/openrouter', '/vercel'],
  },
  tools: { packages: ['core'], peers: ['zod'], entries: ['/cloudflare'] },
  runtime: { packages: ['core'], peers: ['ai', 'zod', '@types/node'], entries: ['', '/ai-sdk'] },
  mcp: {
    entries: ['/tools'],
    packages: ['core', 'mcp'],
    peers: ['zod', '@types/node', '@modelcontextprotocol/client'],
  },
  issuer: {
    packages: ['core', 'mcp', 'auth'],
    peers: ['@types/node', '@modelcontextprotocol/client'],
  },
  agent: {
    packages: ['core'],
    peers: [
      'valibot',
      '@valibot/to-json-schema',
      'zod',
      '@types/node',
      'ai',
      '@ai-sdk/openai',
      '@openrouter/ai-sdk-provider',
    ],
  },
  shared: {
    packages: ['core', 'mcp', 'auth'],
    peers: ['zod', '@types/node', 'ai', '@modelcontextprotocol/client'],
  },
  otel: { packages: ['core', 'otel'], peers: ['@opentelemetry/api', '@types/node'] },
};

try {
  const { packs, workspace, tarball } = packWorkspaces(root);
  const checked = new Set();
  for (const [name, { packages, peers, entries }] of Object.entries(consumers)) {
    const cwd = join(root, name);
    mkdirSync(cwd);
    writeFileSync(join(cwd, 'package.json'), JSON.stringify({ private: true, type: 'module' }));
    const install = (...dependencies) =>
      execFileSync(
        'npm',
        ['install', '--ignore-scripts', '--no-audit', '--no-fund', '--prefer-offline', ...dependencies],
        { cwd },
      );
    // The MCP SDK's own Zod dependency must not mask a dependency of our adapters.
    install(
      ...(name === 'issuer' ? ['--install-strategy=nested'] : []),
      ...packages.map(tarball),
      ...peers.map(pinned),
    );
    for (const pkg of packages.map(workspace)) {
      if (checked.has(pkg.name)) continue;
      checkPackage(pkg, cwd, workspace('core').version);
      checked.add(pkg.name);
    }
    if (entries) {
      const imports = entries
        .map((path, i) => `import * as entry${i} from '@agent-inside/core${path}'; void entry${i};`)
        .join('\n');
      writeFileSync(join(cwd, 'imports.mts'), imports);
      // Check the minimal peer set before installing Auth or Workers types.
      if (name !== 'client') compile(cwd, '--noEmit', 'imports.mts');
      execFileSync(process.execPath, ['--input-type=module', '-e', imports], { cwd });
    }
    if (name === 'tools' || name === 'runtime') checkToolContract(cwd, name === 'runtime');
    if (name === 'tools') {
      mkdirSync(join(cwd, 'examples/typescript'), { recursive: true });
      copyFileSync('examples/typescript/worker.mjs', join(cwd, 'examples/typescript/worker.mjs'));
      writeFileSync(
        join(cwd, 'workers.mts'),
        `
        import { workersProvider, type WorkersProviderBinding } from '@agent-inside/core/cloudflare';
        declare const ai: WorkersProviderBinding;
        export const model = workersProvider(ai, 'gateway', { models: 'small' });
      `,
      );
      compile(cwd, '--declaration', '--emitDeclarationOnly', 'workers.mts');
      assert.doesNotMatch(readFileSync(join(cwd, 'workers.d.mts'), 'utf8'), /node_modules|core\/dist\//);
      await checkWorker(cwd);
      continue;
    }
    if (name === 'runtime') {
      for (const example of [
        'history',
        'restaurant/journey',
        'file-threads',
        'support/local-provider',
        'support/models',
        'support/inventory',
      ]) {
        const file = 'examples/typescript/' + example + '.mjs';
        mkdirSync(join(cwd, dirname(file)), { recursive: true });
        copyFileSync(file, join(cwd, file));
      }
      execFileSync(
        process.execPath,
        ['--test', 'examples/typescript/history.mjs', 'examples/typescript/restaurant/journey.mjs'],
        { cwd, stdio: 'inherit' },
      );
      continue;
    }
    if (name === 'otel') {
      const observer = "import {openTelemetry} from '@agent-inside/otel'; const observe = openTelemetry();";
      writeFileSync(
        join(cwd, 'observer.mts'),
        observer + "const listener: (event: import('@agent-inside/core').AgentEvent) => void = observe;",
      );
      compile(cwd, '--noEmit', 'observer.mts');
      execFileSync(process.execPath, ['--input-type=module', '-e', observer], { cwd });
      continue;
    }
    if (name === 'client') {
      writeFileSync(join(cwd, 'core-only.mts'), readFileSync('test/typescript/core-only.mts'));
      copyFileSync('test/typescript/provider.mts', join(cwd, 'provider.mts'));
      copyFileSync('test/thread-store.ts', join(cwd, 'thread-store.ts'));
      execFileSync(
        process.execPath,
        [
          '--input-type=module',
          '-e',
          `
        import assert from 'node:assert/strict';
        import { readFileSync } from 'node:fs';
        const core = JSON.parse(readFileSync('node_modules/@agent-inside/core/package.json', 'utf8'));
        for (const path of ['access', 'portable', 'testing', 'context', 'context/schema', 'http', 'errors', 'presentation', 'structured', 'experimental/agent', 'experimental/structured'])
          assert.throws(() => import.meta.resolve('@agent-inside/core/' + path), { code: 'ERR_PACKAGE_PATH_NOT_EXPORTED' });
        for (const peer of [...Object.keys(core.peerDependencies), '@nestjs/common', '@agent-inside/mcp', '@agent-inside/auth', '@agent-inside/otel'])
          assert.throws(() => import.meta.resolve(peer), {code:'ERR_MODULE_NOT_FOUND'});
      `,
        ],
        { cwd },
      );
      writeFileSync(
        join(cwd, 'client.mts'),
        "import {createAgentClient} from '@agent-inside/core/client'; const client=createAgentClient({endpoint:'/chat'}); const reply=await client.send('red'); if(reply.finishReason==='completed') reply.data.text.toUpperCase(); else reply.interrupt.summary.toUpperCase();",
      );
      const offline = text => Array.from(text.matchAll(/^```javascript\r?\n([\s\S]*?)^```/gm), m => m[1]);
      const [read, agent, http] = offline(readFileSync('docs/typescript/README.md', 'utf8'));
      assert.equal(read, offline(readFileSync(join(cwd, 'node_modules/@agent-inside/core/README.md'), 'utf8'))[0]);
      for (const example of [agent, agent.slice(0, agent.indexOf('const turn =')) + http]) {
        const output = execFileSync(process.execPath, ['--input-type=module', '-e', read + example], {
          cwd,
          encoding: 'utf8',
        });
        assert.deepEqual(output.trim().split(/\r?\n/), ['5 to 9 pm', '5 to 9 pm']);
      }
      writeFileSync(join(cwd, 'read.mts'), read);
      for (const target of ['browser', 'node', 'workerd']) {
        await checkInitialLoad(cwd, 'read', target);
      }
      await checkInitialLoad(cwd, 'client', 'browser');
      compile(
        cwd,
        '--exactOptionalPropertyTypes',
        '--declaration',
        'core-only.mts',
        'provider.mts',
        'thread-store.ts',
        'client.mts',
        'read.mts',
        'imports.mts',
      );
      execFileSync(process.execPath, ['core-only.mjs'], { cwd });
      continue;
    }
    if (name === 'shared') {
      const readme = readFileSync('README.md', 'utf8');
      const snippets = readme.matchAll(/^```js\r?\n([\s\S]*?)^```/gm);
      const [intro, mcp] = Array.from(snippets, match => match[1]);
      assert.ok(mcp, 'Document how to serve the chat tools over MCP');
      const lookup = intro?.match(/const tools = \{[\s\S]*?^\};/m)?.[0];
      assert.ok(
        // The shared README also grants MCP access and publishes an output schema.
        lookup &&
          readFileSync('docs/typescript/README.md', 'utf8').includes(
            lookup.replace('    enabled: true,\n', '').replace('    outputSchema: z.array(z.string()),\n', ''),
          ),
        'Use the same lookup in the README and the runnable guide',
      );
      writeFileSync(
        join(cwd, 'intro.mts'),
        `
        declare const model: import('ai').LanguageModel;
        declare const venue: { findTables(guests: number): string[] };
        ${intro}
        ${mcp}
      `,
      );
      compile(cwd, '--noEmit', 'intro.mts');
    }
    if (name === 'agent') {
      const first = readFileSync('docs/typescript/README.md', 'utf8').match(/^```js\r?\n([\s\S]*?)^```/m)?.[1];
      assert.ok(first, 'Document the first conversation in a JavaScript block');
      assert.doesNotMatch(first, /from ['"]\./, 'The first conversation must work outside the checkout');
      writeFileSync(join(cwd, 'first.mts'), first);
      const [typed, client] = Array.from(
        readFileSync('docs/typescript/structured.md', 'utf8').matchAll(/^```ts\r?\n([\s\S]*?)^```/gm),
        m => m[1],
      );
      writeFileSync(
        join(cwd, 'typed.mts'),
        `
        import { createAgentClient } from '@agent-inside/core/client';
        ${first.slice(0, first.indexOf('const turn ='))}
        ${typed}
        ${client}
        }
      `,
      );
      const toolsGuide = readFileSync('docs/typescript/tools.md', 'utf8');
      function toolExample(heading, guide = toolsGuide) {
        const section = guide.split('## ' + heading + '\n')[1]?.split('\n## ')[0];
        const code = section?.match(/^```ts\r?\n([\s\S]*?)^```/m)?.[1];
        assert.ok(code, 'Missing TypeScript example in ' + heading);
        return code;
      }
      writeFileSync(
        join(cwd, 'approval-client.mts'),
        `
        import type { Interrupt } from '@agent-inside/core/server';
        declare function showConfirmation(preview: Interrupt): Promise<boolean>;
        declare function renderAnswer(text: string): void;
        ${toolExample('Connect one endpoint', readFileSync('docs/typescript/headless-ui.md', 'utf8'))}
      `,
      );
      writeFileSync(
        join(cwd, 'tables.mts'),
        toolExample('Look up tables') +
          '\ndeclare const venue: { findTables(guests: number): string[] };\nexport { tables };',
      );
      copyFileSync('examples/typescript/inventory-tools.ts', join(cwd, 'inventory-tools.mts'));
      const httpGuide = readFileSync('docs/typescript/http.md', 'utf8');
      const once = toolExample('Ask once', httpGuide);
      const chatSetup = once.slice(0, once.indexOf('export function chat'));
      const modelSetup = toolExample('Connect the model', httpGuide);
      writeFileSync(join(cwd, 'once.mts'), modelSetup + once);
      writeFileSync(join(cwd, 'continue.mts'), modelSetup + chatSetup + toolExample('Continue a chat', httpGuide));
      const history = toolExample('Application-owned history', readFileSync('docs/typescript/context.md', 'utf8'));
      const limits = toolExample('Set limits for one run', readFileSync('docs/typescript/invocation.md', 'utf8'));
      const observation = toolExample(
        'Read a past observation',
        readFileSync('docs/typescript/history-internals.md', 'utf8'),
      );
      writeFileSync(join(cwd, 'followups.mts'), modelSetup + chatSetup + history + limits + observation);
      const booking = toolExample('Ask what would change');
      writeFileSync(
        join(cwd, 'http.mts'),
        booking +
          `
        interface BookingService {
          quote(guests: number): Promise<{
            revision: string; date: string; current: { guests: number; totalJPY: number }; totalJPY: number;
          }>;
          change(guests: number, options: { expectedVersion: string; idempotencyKey: string }): Promise<{ guests: number; totalJPY: number }>;
        }
        import type { ThreadStore, Interrupt } from '@agent-inside/core/server';
        declare const model: import('ai').LanguageModel;
        declare const conversations: Required<ThreadStore>;
        declare const tenantId: string, userId: string, venueId: string, bookingId: string, membershipRevision: string;
        declare const context: BookingContext;
        declare function showConfirmation(preview: Omit<Interrupt, 'interruptId'>): Promise<boolean>;
        ${toolExample('Register once, decide per request', readFileSync('docs/typescript/confirmation.md', 'utf8'))}
        ${toolExample('Share one agent', httpGuide)}
        export { bookingTools };
      `,
      );
      const screen = toolExample(
        'Restrict a screen to the current shop',
        readFileSync('docs/typescript/screen.md', 'utf8'),
      );
      writeFileSync(join(cwd, 'screen.mts'), screen + '\nexport { tool, stock };');
      copyFileSync('sdk/typescript/core/test/assistant-types.mts', join(cwd, 'assistant-types.mts'));
      const coreGuide = readFileSync(join(cwd, 'node_modules/@agent-inside/core/README.md'), 'utf8');
      const lookup = coreGuide.match(/^```js\r?\n([\s\S]*?)^```/m)?.[1];
      assert.ok(lookup, 'Include a standalone lookup in the installed Core README');
      writeFileSync(join(cwd, 'lookup.mts'), lookup);
      // Compile the invocation examples against the shipped API.
      copyFileSync('docs/typescript/invocation.mts', join(cwd, 'invocation.mts'));
      const snippet = readFileSync('docs/typescript/providers/README.md', 'utf8').match(
        /^```ts\r?\n([\s\S]*?)^```/m,
      )?.[1];
      assert.ok(snippet, 'Document the AI SDK provider in a TypeScript block');
      writeFileSync(join(cwd, 'provider.mts'), snippet);
    }
    if (name === 'issuer') {
      await checkAuthBundle(cwd);
      execFileSync(
        process.execPath,
        [
          '--input-type=module',
          '-e',
          `
        import assert from 'node:assert/strict';
        for (const path of ['client','mysql']) assert.throws(() => import.meta.resolve('@agent-inside/auth/'+path),{code:'ERR_PACKAGE_PATH_NOT_EXPORTED'});
      `,
        ],
        { cwd },
      );
      copyFileSync('sdk/typescript/mcp/test/issuer-only.mts', join(cwd, 'issuer-only.mts'));
      compile(cwd, '--exactOptionalPropertyTypes', 'issuer-only.mts');
      execFileSync(process.execPath, ['issuer-only.mjs'], { cwd, stdio: 'inherit' });
      continue;
    }
    if (name === 'shared') {
      for (const file of [
        'shared',
        'approval',
        'file-threads',
        'support/staff',
        'support/staff-tools',
        'support/inventory',
        'support/local-auth',
        'support/local-provider',
        'support/models',
      ]) {
        const example = 'examples/typescript/' + file + '.mjs';
        mkdirSync(join(cwd, dirname(example)), { recursive: true });
        copyFileSync(example, join(cwd, example));
      }
      execFileSync(process.execPath, ['examples/typescript/approval.mjs'], { cwd, stdio: 'inherit' });
      const output = execFileSync(process.execPath, ['examples/typescript/shared.mjs'], {
        cwd,
        encoding: 'utf8',
      });
      assert.match(output, /Chat: red: 12 bottles\s+MCP: red: 12 bottles/);
      copyFileSync('test/typescript/shared.mts', join(cwd, 'shared.mts'));
      compile(
        cwd,
        '--exactOptionalPropertyTypes',
        '--skipLibCheck',
        '--declaration',
        '--emitDeclarationOnly',
        'shared.mts',
      );
      assert.doesNotMatch(readFileSync(join(cwd, 'shared.d.mts'), 'utf8'), /node_modules|core\/dist\//);
      continue;
    }
    const example = name === 'agent' ? 'example.mjs' : 'mcp.mjs';
    mkdirSync(join(cwd, 'support'), { recursive: true });
    for (const file of [
      example,
      'support/inventory.mjs',
      ...(name === 'agent' ? ['support/local-provider.mjs', 'support/models.mjs', 'server.mjs'] : []),
    ])
      copyFileSync('examples/typescript/' + file, join(cwd, file));
    if (name === 'mcp') {
      execFileSync(
        process.execPath,
        [
          '--input-type=module',
          '-e',
          "import assert from 'node:assert/strict'; assert.throws(() => import.meta.resolve('ai'), { code: 'ERR_MODULE_NOT_FOUND' });",
        ],
        { cwd },
      );
    }
    if (name === 'agent')
      execFileSync(
        process.execPath,
        [
          '--input-type=module',
          '-e',
          `
      import assert from 'node:assert/strict';
      import {inventoryAgent,handleInventory} from './server.mjs';
      import {inventory} from './support/inventory.mjs';
      import {localProvider} from './support/local-provider.mjs';
      const response=await handleInventory(inventoryAgent({model:localProvider.model,decide:localProvider.decide}),new Request('https://example.test',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({message:'red'})}),{tenantId:'shop',userId:'alice',inventory,canReadStock:true},{});
      assert.equal((await response.json()).data.text,'red: 12 bottles');
    `,
        ],
        { cwd },
      );
    const answer = execFileSync(process.execPath, [example], { cwd, encoding: 'utf8' });
    assert.match(answer, /\b12\b/);
    // Only the MCP fixture needs Auth for its bearer configuration.
    assert.ok(!existsSync(join(cwd, 'node_modules/@agent-inside/auth')));
    install(name === 'agent' ? pinned('@cloudflare/workers-types') : tarball('auth'));
    copyFileSync('test/typescript/' + name + '.mts', join(cwd, 'consumer.mts'));
    if (name === 'agent') {
      // A root import can hide inaccessible types in the standalone SDK entry.
      copyFileSync('test/typescript/ai-sdk.mts', join(cwd, 'ai-sdk.mts'));
      compile(
        cwd,
        '--declaration',
        '--emitDeclarationOnly',
        '--exactOptionalPropertyTypes',
        '--skipLibCheck',
        'ai-sdk.mts',
      );
    }
    // Check all declarations in strict mode, then the consumer in exact mode as well.
    const modes =
      name === 'agent' ? [[], ['--exactOptionalPropertyTypes', '--skipLibCheck']] : [['--exactOptionalPropertyTypes']];
    const guides =
      name === 'agent'
        ? [
            'provider.mts',
            'invocation.mts',
            'first.mts',
            'lookup.mts',
            'typed.mts',
            'approval-client.mts',
            'http.mts',
            'once.mts',
            'continue.mts',
            'followups.mts',
          ]
        : [];
    for (const flags of modes)
      compile(
        cwd,
        ...flags,
        '--declaration',
        '--emitDeclarationOnly',
        'consumer.mts',
        ...guides,
        ...(name === 'agent' && !flags.length
          ? ['assistant-types.mts', 'tables.mts', 'inventory-tools.mts', 'screen.mts']
          : []),
      );
    console.log(name + ' installed, executed and emitted declarations');
  }
  assert.equal(checked.size, packs.length);
  if (process.argv.includes('--keep-packs')) {
    const destination = mkdtempSync(join(tmpdir(), 'agent-inside-preview-'));
    for (const { filename } of packs) copyFileSync(join(root, filename), join(destination, filename));
    console.log('Verified tarballs in ' + destination);
  }
} finally {
  rmSync(root, { recursive: true, force: true });
}
