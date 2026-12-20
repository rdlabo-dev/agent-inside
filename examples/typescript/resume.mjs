import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createAgent } from '@agent-inside/core/ai-sdk';
import { fileThreads } from './file-threads.mjs';
import { offlineProvider } from './support/local-provider.mjs';

const dir = await mkdtemp(join(tmpdir(), 'seats-'));
async function connect() {
  // A fresh model can only see the previous answer through the restored thread.
  const { models } = offlineProvider('other', prompt => {
    const previous = prompt.findLast(message => message.role === 'assistant');
    return { type: 'text', text: previous?.content[0].text === 'Four seats.' ? 'Yes, four.' : 'Four seats.' };
  });
  return createAgent({ model: models.routine }).threads({
    conversations: await fileThreads(dir),
  });
}
try {
  const scope = ['local'];
  const thread = (await connect()).thread({ scope });
  const first = await thread.run('How many seats?');
  if (first.finishReason !== 'completed') throw new Error(first.finishReason);
  console.log(first.text);
  const restarted = await connect();
  const next = await restarted.thread({ id: thread.id, scope }).run('Was that four?');
  if (next.finishReason !== 'completed') throw new Error(next.finishReason);
  console.log(next.text);
} finally {
  await rm(dir, { recursive: true, force: true });
}
