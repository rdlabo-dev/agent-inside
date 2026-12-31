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
optimized.initSync({ module: readFileSync(join(folder, 'engine_bg.wasm')) });
for (const [name, question, field, description, tokens, expected] of JSON.parse(readFileSync(cases, 'utf8'))) {
  for (const reverse of [false, true]) {
    const order = values => (reverse ? values.toReversed() : values);
    const args = [question, field, description, order(tokens)];
    const actual = optimized.evaluate(...args);
    assert.deepEqual(raw.evaluate(...args), actual, name);
    assert.deepEqual(actual, expected ? order(expected.slice(1)) : undefined, name);
  }
}
