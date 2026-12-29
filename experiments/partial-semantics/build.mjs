import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const folder = fileURLToPath(new URL('.', import.meta.url));
const target = mkdtempSync(join(tmpdir(), 'partial-semantics-'));
function run(name, args) {
  execFileSync(name, args, { cwd: folder, stdio: 'inherit' });
}

try {
  const wasm = 'wasm32-unknown-unknown';
  const common = ['--offline', '--locked', '--lib', '--target-dir', target];
  run('cargo', ['test', ...common]);
  run('cargo', ['build', ...common, '--release', '--target', wasm]);
  let file = join(target, wasm, 'release', 'partial_semantics.wasm');
  if (process.argv.includes('--optimize')) {
    const dst = join(target, 'small.wasm');
    run('wasm-opt', ['--all-features', '-Oz', file, '-o', dst]);
    file = dst;
  }
  const bytes = readFileSync(file);
  const runtime = ['index.mjs', 'structure.mjs', 'match.mjs', 'evaluation/labels.mjs'].reduce(
    (sum, f) => sum + readFileSync(join(folder, f)).length,
    bytes.length,
  );
  console.log({ wasm: bytes.length, runtime });
  if (runtime > 100000 || WebAssembly.Module.imports(new WebAssembly.Module(bytes)).length)
    throw Error('Runtime budget exceeded');
  mkdirSync(join(folder, 'dist'), { recursive: true });
  copyFileSync(file, join(folder, 'dist', 'partial.wasm'));
  run(process.execPath, ['--test', 'tests/graph.mjs', 'tests/labels.mjs', 'tests/oracle.mjs']);
} finally {
  rmSync(target, { force: true, recursive: true });
}
