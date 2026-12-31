// Check both entry points on the same fixtures before using the optimized artifact.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import * as optimized from '../dist/engine.js';
import * as raw from '../dist/engine.js?original';
import panel from '../dist/panel.json' with { type: 'json' };

raw.initSync({ module: readFileSync(process.argv[2]) });
optimized.initSync({ module: readFileSync(new URL('../dist/engine_bg.wasm', import.meta.url)) });
let count = 0;
for (const [name, q, key, label, tokens, expected] of panel.cases) {
  for (const plugins of panel.setups) {
    const args = [plugins, q, key, label, tokens];
    assert.equal(raw.registered(plugins), true);
    assert.equal(optimized.registered(plugins), true);
    const actual = optimized.evaluate(...args);
    assert.deepEqual(raw.evaluate(...args), actual, name);
    assert.deepEqual(actual, expected && plugins.includes(expected[0]) ? expected : undefined, name);
    count++;
  }
}
console.log('Matching calculations before and after optimization', count);
