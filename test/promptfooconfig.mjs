import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { cases, replay } from './stock.mjs';

function git(...args) {
  try {
    return execFileSync('git', args, { encoding: 'utf8' }).trim();
  } catch {
    return undefined;
  }
}

function buildDigest(root) {
  if (!existsSync(root)) return undefined;
  const digest = createHash('sha256');
  for (const relative of readdirSync(root, { recursive: true }).sort()) {
    const file = join(root, relative);
    if (!statSync(file).isFile() || !/\.(js|wasm)$/.test(relative)) continue;
    digest.update(relative + '\0');
    digest.update(readFileSync(file));
  }
  return digest.digest('hex');
}

const dataset = readFileSync(new URL('./stock.mjs', import.meta.url));
const sdk = JSON.parse(readFileSync('sdk/typescript/core/package.json', 'utf8'));
const status = git('status', '--porcelain');

export default {
  description: 'Scripted stock regressions',
  metadata: {
    sdk: {
      version: sdk.version,
      revision: git('rev-parse', 'HEAD'),
      ...(status === undefined ? {} : { dirty: !!status }),
      buildSha256: buildDigest('sdk/typescript/core/dist'),
    },
    dataset: {
      path: 'test/stock.mjs',
      cases: cases.length,
      sha256: createHash('sha256').update(dataset).digest('hex'),
    },
    liveModels: false,
  },
  prompts: ['{{task}}'],
  providers: [
    {
      id: () => 'next',
      async callApi(id) {
        const { answer, reads, calls } = await replay(cases.find(task => task.id === id));
        return { output: answer ?? '(empty)', metadata: { reads, calls } };
      },
    },
  ],
  tests: cases.map(({ id, question, missing }) => ({
    description: question,
    vars: { task: id },
    assert: [
      { type: 'equals', value: missing ? 'Which color?' : '12' },
      {
        type: 'javascript',
        value: missing
          ? 'context.providerResponse.metadata.reads.length === 0'
          : 'JSON.stringify(context.providerResponse.metadata.reads) === \'["red"]\'',
      },
    ],
  })),
};
