// Check the same measurements before and after binary optimization, including skips.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const [, , folder, cases] = process.argv;
const url = pathToFileURL(join(folder, 'engine.js'));
const raw = await import(url + '?raw');
const optimized = await import(url);
raw.initSync({ module: readFileSync(join(folder, 'raw.wasm')) });
const binary = readFileSync(join(folder, 'engine_bg.wasm'));
// Leave 24 kB of a 100 kB budget for SDK support when both official calculators are installed.
assert.ok(binary.length <= 38_000, `Calculator Wasm grew to ${binary.length} bytes`);
const { memory } = optimized.initSync({ module: binary });
const page = 65_536;
assert.ok(memory.buffer.byteLength <= 2 * page, 'Unexpected initial Wasm memory');
const panel = JSON.parse(readFileSync(cases, 'utf8'));
for (const [name, question, field, description, tokens, expected] of panel) {
  for (const reverse of [false, true]) {
    const order = values => (reverse ? values.toReversed() : values);
    const args = [question, field, description, order(tokens)];
    const actual = optimized.evaluate(...args);
    assert.deepEqual(raw.evaluate(...args), actual, name);
    assert.deepEqual(actual, expected ? order(expected.slice(1)) : undefined, name);
  }
}

// Reusing one instance must also reuse storage between calls.
const warm = memory.buffer.byteLength;
for (let i = 0; i < 64; i++) {
  for (const [, question, field, description, tokens] of panel) {
    optimized.evaluate(question, field, description, tokens);
  }
}
assert.ok(memory.buffer.byteLength <= warm + page, 'Wasm memory keeps growing on repeated readings');
