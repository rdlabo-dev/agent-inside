import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { build } from 'esbuild';
import { Miniflare } from 'miniflare';

export async function checkAuthBundle(cwd) {
  // Grant checks run in Auth without loading Core or WebAssembly.
  const { metafile } = await build({
    stdin: { resolveDir: cwd, contents: "export { createAuth } from '@agent-inside/auth';" },
    bundle: true,
    conditions: ['workerd'],
    external: ['*.wasm'],
    format: 'esm',
    metafile: true,
    write: false,
  });
  const inputs = Object.keys(Object.values(metafile.outputs)[0].inputs);
  assert.ok(
    inputs.every(path => !path.includes('/core/dist/') && !path.endsWith('.wasm')),
    'createAuth bundled the agent runtime',
  );
}

// Bundle the installed package with the Workers condition. workerd requires
// compiled Wasm modules and rejects dynamic compilation from embedded bytes.
export async function checkWorker(cwd) {
  const { outputFiles } = await build({
    stdin: {
      resolveDir: cwd,
      contents: `
        import { answerStock } from './examples/typescript/worker.mjs';
        const AI = { async run(model, input) {
          if (input.tool_choice?.name === 'decide') {
            const {questions} = JSON.parse(input.input.at(-1).content);
            const answers = Object.fromEntries(Object.keys(questions).map(key => [key, {
              choice: key === 'difficulty' ? 'routine' : key === 'read' ? 'other' : 'accept', confidence: 1
            }]));
            return { status: 'completed', usage:{total_tokens:2}, output: [
              { type: 'function_call', name: 'decide', arguments: JSON.stringify(answers) }
            ] };
          }
          return { status: "completed", usage:{total_tokens:7}, output: [
            input.input.at(-1).content.includes('"count":12')
              ? {type: 'function_call', name: 'answer_question', arguments: JSON.stringify({ message: 'red: 12' })}
              : {type: 'function_call', name: 'stock', arguments: JSON.stringify({ sku: 'red' })}
          ] };
        }};
        export default { fetch(request) {
          return answerStock({AI, GATEWAY_ID:'stock'}, request, async () => 12);
        }};
      `,
    },
    bundle: true,
    conditions: ['workerd'],
    format: 'esm',
    write: false,
    plugins: [
      {
        name: 'compiled-wasm',
        setup(builder) {
          builder.onResolve({ filter: /\.wasm$/ }, () => ({ path: './turn.wasm', external: true }));
        },
      },
    ],
  });
  const modules = {
    'worker.mjs': { type: 'esm', contents: outputFiles[0].text },
    'turn.wasm': {
      type: 'wasm',
      contents: readFileSync(join(cwd, 'node_modules/@agent-inside/core/turn.wasm')),
    },
  };
  const worker = new Miniflare({
    telemetry: { enabled: false },
    workers: [
      {
        config: {
          name: 'consumer',
          compatibilityDate: '2026-06-01',
          manifest: { mainModule: 'worker.mjs', modules },
        },
      },
    ],
  });
  try {
    const response = await worker.dispatchFetch('https://example.test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'stock?' }),
    });
    assert.deepEqual((await response.json()).data, { text: 'red: 12', finishReason: 'completed' });
  } finally {
    await worker.dispose();
  }
}
