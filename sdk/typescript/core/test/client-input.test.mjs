import assert from 'node:assert/strict';
import test from 'node:test';
import { createAgentClient } from '@agent-inside/core/client';
import { readAgentRequest } from '@agent-inside/core/server';

const endpoint = 'https://example.com/agent';
function ok() {
  return Response.json({
    data: { text: 'Done', finishReason: 'completed' },
    meta: { threadId: null, usage: { totalTokens: 3 } },
  });
}

test('text keeps the JSON message and extra body fields, including literal attachment placeholders', async () => {
  const client = createAgentClient({
    endpoint,
    async fetch(url, init) {
      const request = new Request(url, init);
      assert.equal(request.headers.get('content-type'), 'application/json');
      assert.deepEqual(await request.clone().json(), { shop: 2, message: '[image attachment]' });
      assert.deepEqual(await readAgentRequest(request), {
        message: '[image attachment]',
        body: { shop: 2 },
      });
      return ok();
    },
  });
  await client.send('[image attachment]', { body: { shop: 2, message: 'shadow' } });
});

test('multipart preserves ordered input and snapshots views before dispatch', async () => {
  const content = [
    { type: 'text', text: 'Inspect\nthis' },
    { type: 'image', mediaType: 'image/png', data: new Uint8Array([0, 1, 2, 3]).subarray(1, 3) },
    { type: 'audio', mediaType: 'audio/wav', data: new Uint8Array([4, 5]) },
    { type: 'text', text: 'and compare' },
    { type: 'file', mediaType: 'application/pdf', data: new Uint8Array([6, 7]) },
  ];
  const expected = structuredClone(content);
  const client = createAgentClient({
    endpoint,
    headers: { 'content-type': 'application/json', authorization: 'Bearer test' },
    async fetch(url, init) {
      const request = new Request(url, init);
      assert.equal(request.headers.get('authorization'), 'Bearer test');
      assert.match(request.headers.get('content-type'), /^multipart\/form-data; boundary=/);
      assert.deepEqual(await readAgentRequest(request), {
        message: { content: expected },
        body: { shop: 2 },
      });
      return ok();
    },
  });
  const result = client.send({ content }, { body: { shop: 2 } });
  content[1].data.fill(0);
  content.reverse();
  assert.equal((await result).data.text, 'Done');
});

test('browser files and untyped blobs use the same ordered multipart contract as bytes', async () => {
  const file = new File(['a'], 'private.png', { type: 'image/png' });
  const client = createAgentClient({
    endpoint,
    async fetch(url, init) {
      assert.equal(init.body.get('part-1').name, 'part-1');
      assert.equal(init.body.get('body').includes(file.name), false);
      const { message } = await readAgentRequest(new Request(url, init));
      assert.deepEqual(message.content, [
        { type: 'text', text: 'Inspect' },
        { type: 'image', mediaType: 'image/png', data: new Uint8Array([97]) },
        { type: 'audio', mediaType: 'audio/wav', data: new Uint8Array([98]) },
        { type: 'file', mediaType: 'application/pdf', data: new Uint8Array([99]) },
      ]);
      return ok();
    },
  });
  await client.send({
    content: [
      { type: 'text', text: 'Inspect' },
      { type: 'image', data: file },
      { type: 'audio', mediaType: 'audio/wav', data: new Blob(['b']) },
      { type: 'file', mediaType: 'application/pdf', data: new Uint8Array([99]) },
    ],
  });
});

test('multipart normalizes explicit MIME types for files and bytes before dispatch', async () => {
  const client = createAgentClient({
    endpoint,
    async fetch(url, init) {
      const { message } = await readAgentRequest(new Request(url, init));
      assert.equal(message.content[0].mediaType, 'image/png');
      return ok();
    },
  });
  const file = new File(['a'], 'private.png', { type: 'image/png' });
  for (const data of [file, new Uint8Array([1])]) {
    for (const mediaType of ['image/PNG', 'IMAGE/PNG']) {
      await client.send({ content: [{ type: 'image', mediaType, data }] });
    }
  }
});

test('missing, duplicated, unexpected and mismatched file fields fail before dispatch', async () => {
  const image = { type: 'image', mediaType: 'image/png' };
  const body = JSON.stringify({ message: { content: [image] } });
  const png = new Blob(['a'], { type: 'image/png' });
  for (const files of [
    [],
    [png, png],
    [new Blob(['a'], { type: 'image/jpeg' })],
    [new Blob([], { type: 'image/png' })],
  ]) {
    const form = new FormData();
    form.append('body', body);
    for (const file of files) form.append('part-0', file);
    await assert.rejects(readAgentRequest(new Request(endpoint, { method: 'POST', body: form })));
  }
  const form = new FormData();
  form.append('body', body);
  form.append('part-0', png);
  form.append('unexpected', 'extra');
  await assert.rejects(readAgentRequest(new Request(endpoint, { method: 'POST', body: form })));
  await assert.rejects(
    readAgentRequest(
      new Request(endpoint, {
        method: 'POST',
        body,
        headers: { 'content-type': 'application/json' },
      }),
    ),
  );
});

test('invalid inputs never reach fetch', async () => {
  const client = createAgentClient({ endpoint, fetch: assert.fail });
  const image = { type: 'image', mediaType: 'image/png', data: new Uint8Array([1]) };
  for (const content of [
    [],
    Array(33).fill(image),
    [{ ...image, data: { [Symbol.toStringTag]: 'Blob', type: 'image/png', size: 1 } }],
    [{ type: 'image', data: new Blob(['x']) }],
    [{ ...image, data: new Blob([]) }],
    [{ ...image, data: new Blob(['x'], { type: 'image/jpeg' }) }],
    [image, { ...image, data: new Blob([new Uint8Array(10 * 1024 * 1024)]) }],
    [{ ...image, mediaType: 'audio/wav' }],
    [{ ...image, data: new Uint8Array(10 * 1024 * 1024 + 1) }],
  ]) {
    await assert.rejects(client.send({ content }), /Invalid agent input/);
  }
});

test('client rejects untrusted history without reading it', () => {
  const options = { endpoint, fetch: assert.fail };
  Object.defineProperty(options, 'history', { get: assert.fail });
  assert.throws(() => createAgentClient(options), /Unsupported agent client setting: history/);
});

test('client rejects private run context before sending a request', async () => {
  const client = createAgentClient({ endpoint, fetch: assert.fail });
  await assert.rejects(client.send('red', { context: { secret: 'private' } }), /context/);
});

test('a decision sends only the displayed interrupt ID and a boolean to chat', async () => {
  const decision = { interruptId: 'first', approved: false };
  let requests = 0;
  const client = createAgentClient({
    endpoint: '/chat',
    async fetch(url, init) {
      requests++;
      assert.equal(url, '/chat');
      assert.deepEqual(JSON.parse(init.body), decision);
      return ok();
    },
  });
  await assert.rejects(client.send({ ...decision, threadId: 'booking' }), TypeError);
  await assert.rejects(client.send({ ...decision, approved: 'yes' }), TypeError);
  await assert.rejects(client.send({ ...decision, message: 'yes' }), TypeError);
  await assert.rejects(client.send(decision, { body: { approved: true } }), TypeError);
  assert.equal((await client.send(decision)).data.text, 'Done');
  assert.equal(requests, 1);
});
