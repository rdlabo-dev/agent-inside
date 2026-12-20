import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { acceptsEvents } from '../dist/transport/delivery.js';

const cases = JSON.parse(readFileSync(new URL('../../../../test/fixtures/http-accept.json', import.meta.url)));
test('the HTTP adapter only starts an explicitly preferred event stream', () => {
  for (const [accept, expected] of cases) {
    const request = new Request('https://example.test', { headers: { accept } });
    assert.equal(acceptsEvents(request), expected === 'text/event-stream', accept);
  }
});
