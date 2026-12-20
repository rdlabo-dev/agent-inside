import { sdkOptions, scenarioAgent as createAgent } from '../../../../test/model-fixture.mjs';
// One local Lambda invocation per process. The test directory stands in for a
// shared durable store. Lambda's own local disk cannot coordinate cold starts.
import { appendFile, writeFile, mkdir, readFile, rmdir } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { tool } from '@agent-inside/core';

import { z } from 'zod';
import { fileThreads } from '../../../../examples/typescript/file-threads.mjs';
import { actionSdk } from './action-fixture.mjs';

const [, , directory, payload] = process.argv;
const conversations = await fileThreads(directory);
// All invocations in the fixture contend for one thread.
conversations.withLock = async (_, work) => {
  const lock = join(directory, 'busy');
  const deadline = Date.now() + 5000;
  for (;;) {
    try {
      await mkdir(lock);
      break;
    } catch (error) {
      if (error.code !== 'EEXIST' || Date.now() >= deadline) throw error;
      await delay(10);
    }
  }
  try {
    return await work();
  } finally {
    await rmdir(lock);
  }
};
const reserve = tool({
  kind: 'action',
  enabled: ctx => ctx.canReserve,
  description: 'Reserve stock',
  inputSchema: z.strictObject({ sku: z.string() }),
  preview: ({ sku }) => ({ revision: 'v1', summary: 'Reserve ' + sku, changes: { reserved: { after: 1 } } }),
  async execute({ sku }, { context, expectedVersion, idempotencyKey }) {
    // Record every dispatch, including duplicates that a real service might deduplicate.
    await appendFile(
      join(directory, 'writes'),
      JSON.stringify({ ...context.principal, sku, expectedVersion, idempotencyKey }) + '\n',
    );
  },
});
const agent = createAgent({ model: sdkOptions(actionSdk([])), tools: { reserve } }).threads(
  { conversations },
  { version: '1' },
);

async function handler(event) {
  const principal = event.requestContext.authorizer;
  // This application owns a single booking per signed-in account.
  const session = join(directory, 'session');
  const owner = JSON.stringify([principal.tenantId, principal.userId, principal.scopeId]);

  const context = async () => ({
    principal,
    canReserve: JSON.parse(await readFile(join(directory, 'permissions'), 'utf8')).includes('reserve'),
  });
  const request = new Request('https://inventory.example' + event.path, {
    method: event.httpMethod,
    headers: event.headers,
    body: event.body,
  });
  let response;
  if (event.path === '/resume') {
    const { threadId, ...decision } = await request.json();
    const saved = JSON.parse(await readFile(session, 'utf8'));
    if (saved.owner !== owner || saved.threadId !== threadId)
      return { statusCode: 404, body: JSON.stringify({ code: 'thread_not_found' }) };
    response = (await agent.thread({ id: threadId }).resume(decision, { context })).toResponse();
  } else {
    const thread = agent.thread();
    response = (await thread.run(request, { context })).toResponse();
    if (response.ok) await writeFile(session, JSON.stringify({ owner, threadId: thread.id }));
  }
  return { statusCode: response.status, body: await response.text() };
}

console.log(JSON.stringify(await handler(JSON.parse(payload))));
