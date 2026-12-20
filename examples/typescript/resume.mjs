import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createAgent } from '@agent-inside/core/ai-sdk';
import { fileThreads } from './file-threads.mjs';
import { tools } from './support/inventory.mjs';
import { localProvider as provider } from './support/local-provider.mjs';

const dir = await mkdtemp(join(tmpdir(), 'stock-'));
async function connect() {
  return createAgent({ model: provider.models, decide: provider.decide, tools }).threads({
    conversations: await fileThreads(dir),
  });
}
try {
  const scope = ['local'];
  const thread = (await connect()).thread({ scope });
  const first = await thread.run('red');
  if (first.finishReason !== 'completed') throw new Error(first.finishReason);
  const restarted = await connect();
  const next = await restarted.thread({ id: thread.id, scope }).run('blue');
  console.log(next.finishReason, next.threadId === first.threadId);
} finally {
  await rm(dir, { recursive: true, force: true });
}
