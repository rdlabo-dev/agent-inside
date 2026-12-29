import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const cwd = fileURLToPath(new URL('.', import.meta.url));
const output = '../../../dist/plan.wasm';
mkdirSync(new URL('../../../dist/', import.meta.url), { recursive: true });
execFileSync(
  'rustc',
  [
    '--edition=2021',
    '--target',
    'wasm32-unknown-unknown',
    '--crate-type',
    'cdylib',
    '-Copt-level=z',
    '-Cpanic=abort',
    '-Clto',
    '-Ccodegen-units=1',
    '-Cstrip=symbols',
    '-o',
    output,
    'kernel.rs',
  ],
  { cwd, stdio: 'inherit' },
);
function bytes(file) {
  return readFileSync(new URL(file, import.meta.url));
}
const wasm = bytes(output);
if (WebAssembly.Module.imports(new WebAssembly.Module(wasm)).length) throw Error('Unexpected Wasm imports');
const parser = ['partial.wasm', 'index.mjs', 'match.mjs', 'structure.mjs'].reduce(
  (n, file) => n + bytes('../../../' + (file === 'partial.wasm' ? 'dist/' : '') + file).length,
  0,
);
const compute = wasm.length + bytes('executor.mjs').length;
const plan = compute + bytes('protocol.mjs').length + bytes('decisions.mjs').length + bytes('contract.mjs').length;
console.log({ wasm: wasm.length, compute, plan, parser, combined: plan + parser + bytes('hybrid.mjs').length });
execFileSync(process.execPath, ['--test', 'tests.mjs'], { cwd, stdio: 'inherit' });
