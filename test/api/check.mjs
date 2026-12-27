import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import ts from 'typescript';

const options = { strict: true, module: ts.ModuleKind.NodeNext, target: ts.ScriptTarget.ES2023 };
const packages = 'node_modules/@agent-inside';

function json(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

const first = '1.0.0';
const stable = /^1\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

function baselines({ latest }, version) {
  if (latest === 'candidate' && /^(0\.|1\.0\.0(?:-|$))/.test(version)) return ['candidate'];
  if (!stable.test(latest)) throw new Error('Expected a compatibility baseline for ' + version);
  return latest === first ? [first] : [first, 'latest'];
}

// Capture only declarations reachable from installed public imports. Compare with the compiler,
// so whitespace, positional parameter names and declaration order do not form part of the API.
async function capture() {
  const paths = {};
  const runtime = {};
  for (const dir of readdirSync(packages).sort()) {
    const { name, exports } = json(join(packages, dir, 'package.json'));
    for (const [key, entry] of Object.entries(exports)) {
      const path = name + key.slice(1);
      paths[path] = join(dir, entry.types);
      runtime[path] = Object.keys(await import(path)).sort();
    }
  }
  const program = ts.createProgram(
    Object.values(paths).map(file => join(packages, file)),
    options,
  );
  const checker = program.getTypeChecker();
  const printer = ts.createPrinter({ removeComments: true });
  const files = {};
  for (const source of program.getSourceFiles()) {
    const path = relative(packages, source.fileName);
    if (!path.startsWith('..')) files[path] = printer.printFile(source).split('\n');
  }
  const probes = [];
  for (const [path, file] of Object.entries(paths)) {
    const source = program.getSourceFile(join(packages, file));
    const before = `import('./${file.slice(0, -5)}.js')`;
    const after = `import('${path}')`;
    probes.push(`check<typeof ${before}, typeof ${after}>();`);
    for (const symbol of checker.getExportsOfModule(checker.getSymbolAtLocation(source))) {
      const target = symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
      if (!(target.flags & ts.SymbolFlags.Type)) continue;
      const params = target.declarations[0].typeParameters ?? [];
      for (const count of new Set([params.length, params.filter(p => !p.default).length])) {
        const type = '.' + symbol.name + (count ? '<' + Array(count).fill('any').join(', ') + '>' : '');
        probes.push(`check<${before}${type}, ${after}${type}>();`, `check<${after}${type}, ${before}${type}>();`);
      }
    }
  }
  return { runtime, files, probes };
}

function compare({ runtime, files, probes }, current, root) {
  for (const [path, names] of Object.entries(runtime)) {
    assert.ok(Object.hasOwn(current.runtime, path), 'Missing import ' + path);
    for (const name of names) assert.ok(current.runtime[path].includes(name), `Missing ${path} export ${name}`);
  }
  for (const [file, lines] of Object.entries(files)) {
    const path = join(root, file);
    assert.ok(resolve(path).startsWith(resolve(root) + '/'));
    mkdirSync(dirname(path), { recursive: true });
    // The private tool brand is a unique symbol. Resolve it once across the two declaration trees.
    const content =
      file === 'core/dist/handlers.d.ts' && current.files[file]
        ? `export * from '${relative(dirname(path), join(packages, file)).replace('.d.ts', '.js')}';`
        : lines.join('\n');
    writeFileSync(path, content);
  }
  const file = join(root, 'check.mts');
  writeFileSync(file, ['declare function check<Expected, Actual extends Expected>(): void;', ...probes].join('\n'));
  const program = ts.createProgram([file], options);
  return ts.getPreEmitDiagnostics(program);
}

// Apply only documented pre-1.0 changes to the frozen candidate.
function migrateCandidate({ typescript: ts, python }) {
  for (const [name, exports] of [
    ['openrouter', ['openRouterJev']],
    ['vercel', ['vercelDecisions']],
  ]) {
    const path = '@agent-inside/core/' + name;
    assert.deepEqual(ts.runtime[path], exports);
    delete ts.runtime[path];
    ts.probes = ts.probes.filter(probe => !probe.includes("'" + path + "'"));
  }
  ts.probes = ts.probes.filter(probe => !/\.(DecisionProvider|Compression|CompressionGoal)>/.test(probe));
  ts.runtime['@agent-inside/core/cloudflare'] = ts.runtime['@agent-inside/core/cloudflare'].filter(
    name => name !== 'workersJev',
  );
  const workers = 'core/dist/cloudflare.d.ts';
  ts.files[workers] = ts.files[workers]
    .join('\n')
    .replace(/^export declare function workersJev.*$/m, '')
    .replace(' & {\n    reviewer: DecisionProvider;\n}', '')
    .split('\n');
  const types = 'core/dist/types.d.ts';
  ts.files[types] = ts.files[types].map(line =>
    line
      .replace(" | 'review'", '')
      .replace(" | 'tool.review' | 'answer.review'", '')
      .replace(/^ {4}storage\?: ThreadStorage;$/, '    storage?: never;')
      .replace('compression?: Compression;', 'compression?: Record<string, JSONValue>;'),
  );
  delete python['agent_inside.Compression'];
  delete python['agent_inside.CompressionGoal'];
  python['agent_inside.Thread'][0].params.compression.type = 'dict[str, object]';
  delete python['agent_inside.providers.decision'];
  delete python['agent_inside.Agent.__init__'][0].params.reviewer;
  const stage = python['agent_inside.ProgressStage'][0];
  stage.alias = stage.alias.replace(", 'review'", '');
}

function controls() {
  assert.throws(() => baselines({}, '0.7.1'));
  assert.deepEqual(baselines({ latest: 'candidate' }, '1.0.0-rc.1'), ['candidate']);
  assert.throws(() => baselines({ latest: 'candidate' }, '1.0.1'));
  assert.deepEqual(baselines({ latest: '1.0.0' }, '1.0.1'), ['1.0.0']);
  assert.deepEqual(baselines({ latest: '1.2.0' }, '1.3.0'), ['1.0.0', 'latest']);
  assert.throws(() => baselines({ latest: '1.2.0-rc.1' }, '1.3.0'));
  const old = {
    runtime: { test: ['call'] },
    files: {},
    probes: [
      'type Call = (id: number, mode?: string) => boolean;',
      'check<Call, (renamed: number, mode?: string, extra?: number) => boolean>();',
      'check<{a: string, b?: number}, {b?: number, a: string, c?: boolean}>();',
      '// @ts-expect-error required argument',
      'check<Call, (id: number, mode: string) => boolean>();',
      '// @ts-expect-error incompatible return',
      'check<Call, (id: number, mode?: string) => number>();',
      '// @ts-expect-error required property',
      'check<{a: string, b: number}, {a: string, b?: number}>();',
    ],
  };
  const dir = 'dist/api/control';
  mkdirSync(dir, { recursive: true });
  assert.throws(() => compare(old, { runtime: {} }, dir), /Missing import/);
  assert.throws(() => compare(old, { runtime: { test: [] } }, dir), /Missing test export/);
  assert.deepEqual(
    compare(old, old, dir).map(d => d.messageText),
    [],
  );
}

controls();
const [, , version, record] = process.argv;
const manifest = json('test/api/baseline.json');
const selected = baselines(manifest, version);
const current = {
  typescript: await capture(),
  python: JSON.parse(execFileSync('python', ['-B', 'test/api/surface.py'], { encoding: 'utf8' })),
};
for (const id of selected) {
  const old = json(`test/api/${id}.json`);
  if (id === 'candidate') migrateCandidate(old);
  else assert.equal(old.version, id === 'latest' ? manifest.latest : id);
  const issues = compare(old.typescript, current.typescript, 'dist/api/' + id);
  if (issues.length)
    throw new Error(
      ts.formatDiagnosticsWithColorAndContext(issues, {
        getCurrentDirectory: process.cwd,
        getCanonicalFileName: file => file,
        getNewLine: () => '\n',
      }),
    );
  execFileSync('python', ['-B', 'test/api/surface.py', '--compare'], {
    input: JSON.stringify([old.python, current.python]),
    stdio: ['pipe', 'inherit', 'inherit'],
  });
}
if (record) {
  assert.ok(!process.env.CI && record === version && stable.test(record));
  writeFileSync('api.json', JSON.stringify({ version, ...current }, null, 2) + '\n', {
    flag: 'wx',
  });
}
