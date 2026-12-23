// Shared API contract vectors for both SDKs. Cases live in api.json; this
// harness translates them into TypeScript spelling. Keep behavior expectations
// language-neutral: validation means a client-side error before any model call
// or durable write, never an AgentError turn stop.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createAgent, tool, AgentError } from '@agent-inside/core';
import { z } from 'zod';

const cases = JSON.parse(readFileSync(new URL('./api.json', import.meta.url)));
const wellformed = cases.uuids.actionId;
const threadUuid = cases.uuids.thread;

function substitute(value) {
  if (value === 'actionId') return wellformed;
  if (value === 'thread') return threadUuid;
  if (Array.isArray(value)) return value.map(substitute);
  if (value && typeof value === 'object')
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, substitute(v)]));
  return value;
}

function account() {
  const rows = new Map();
  return {
    withLock: (_, work) => work(),
    load: id => rows.get(id),
    save: (id, data) => rows.set(id, data),
  };
}

let modelCalls = 0;
const echo = {
  async doGenerate() {
    modelCalls++;
    return { content: [{ type: 'text', text: 'echo' }] };
  },
};

async function expectValidation(name, promise) {
  const before = modelCalls;
  await assert.rejects(promise, error => {
    assert.ok(!(error instanceof AgentError), `${name}: validation must not become a turn stop: ${error}`);
    return true;
  });
  assert.equal(modelCalls, before, `${name}: validation must precede any model call`);
}

async function expectStop(name, promise, reason) {
  await assert.rejects(promise, error => {
    assert.ok(error instanceof AgentError, `${name}: expected AgentError, got ${error}`);
    assert.equal(error.reason, reason, `${name}: ${error.reason} != ${reason}`);
    return true;
  });
}

const update = tool({
  id: 'booking.update',
  description: 'Change the number of guests',
  inputSchema: z.strictObject({ guests: z.int().min(1) }),
  outputSchema: z.object({ status: z.literal('completed'), text: z.string() }),
  preview: ({ guests }) => ({ revision: '1', summary: 'Change guests?', changes: { guests } }),
  execute: ({ guests }) => ({ status: 'completed', text: `Guests ${guests}` }),
});

// run vectors on a chat agent without actions.
const chat = createAgent({ model: echo });
for (const vector of cases.run) {
  const storage = vector.storage ? account() : undefined;
  const access = storage ? { storage } : {};
  let promise;
  if (vector.kind === 'objectQuestion') {
    promise = chat.run({ threadId: threadUuid, question: 'hi', ...(storage ? { storage } : {}) });
  } else if (vector.kind === 'followUp') {
    const options = { threadId: substitute(vector.threadId), ...access };
    promise = chat.run('hi', options);
  } else {
    const options = { ...access };
    if (vector.misspelledTimeout) options.approvalTimeout = 1;
    if (vector.decisionKey) options.actionId = wellformed;
    promise = chat.run('hi', options);
  }
  if (vector.throws === 'validation') {
    await expectValidation(vector.name, promise);
    continue;
  }
  if (vector.stop) {
    await expectStop(vector.name, promise, vector.stop);
    continue;
  }
  const result = await promise;
  assert.equal(result.status, vector.status, vector.name);
  if (vector.thread) assert.ok(result.threadId, `${vector.name}: expected a thread`);
  if (!vector.thread) assert.ok(!result.threadId, `${vector.name}: expected no thread`);
}

// decision vectors on an agent with actions.
const actions = createAgent({ model: echo, tools: { update }, version: '1' });
for (const vector of cases.decisions) {
  const fields = Object.fromEntries(Object.entries(vector.fields).map(([k, v]) => [k, substitute(v)]));
  const input = { ...fields, ...(vector.storage ? { storage: account() } : {}) };
  const promise = actions.run(input);
  if (vector.throws === 'validation') await expectValidation(vector.name, promise);
  else if (vector.stop) await expectStop(vector.name, promise, vector.stop);
  else assert.fail(`${vector.name}: unknown expectation`);
}

// direct action vectors on the standalone tool.
const context = {};
for (const vector of cases.direct) {
  const useStorage = vector.storage !== false;
  const access = { context, version: '1', ...(useStorage ? { storage: account() } : {}) };
  if (vector.kind === 'scenario') {
    const offer = await update({ guests: 3 }, access);
    assert.equal(offer.status, 'pending', vector.name);
    const approved = await update({ actionId: offer.actionId, action: 'approve', ...access });
    assert.equal(approved.status, 'executed', vector.name);
    const restored = await update.restore(offer.threadId, { context, version: '1', storage: access.storage });
    assert.equal(restored.status, 'executed', vector.name);
    continue;
  }
  if (vector.kind === 'propose') {
    const options = { ...access };
    if (vector.timeout !== undefined) options.approvalTimeoutMs = vector.timeout;
    const promise = update(substitute(vector.args), options);
    if (vector.throws === 'validation') {
      await expectValidation(vector.name, promise);
      continue;
    }
    const offer = await promise;
    assert.equal(offer.status, vector.status, vector.name);
    assert.ok(offer.actionId.startsWith('v1.'), `${vector.name}: action id format`);
    assert.equal(typeof offer.expiresAt, 'number', vector.name);
    continue;
  }
  if (vector.kind === 'decision') {
    const fields = Object.fromEntries(Object.entries(vector.fields).map(([k, v]) => [k, substitute(v)]));
    const input = { ...fields, ...access };
    if (vector.timeout !== undefined) input.approvalTimeoutMs = vector.timeout;
    if (vector.prior) input.prior = [];
    await expectValidation(vector.name, update(input));
    continue;
  }
  if (vector.kind === 'decisionMixedArgs') {
    await expectValidation(vector.name, update({ guests: 3, actionId: wellformed, action: 'approve', ...access }));
    continue;
  }
  assert.fail(`${vector.name}: unknown kind`);
}

console.log('api.mjs ok');
