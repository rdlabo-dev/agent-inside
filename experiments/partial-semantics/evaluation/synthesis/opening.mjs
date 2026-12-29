import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';

// Check the first request against the frozen wording independently of the policy.
const prefix = 'Verify current facts with authorized tools. ';

export function opening(raw, body, omit) {
  const [head, ...rest] = raw.input;
  const remove =
    omit && head?.role === 'developer' && typeof head.content === 'string' && head.content.startsWith(prefix);
  const expected = remove ? [{ ...head, content: head.content.slice(prefix.length) }, ...rest] : raw.input;
  assert(isDeepStrictEqual(body.input, expected), 'Unexpected change to the initial model input');
  return remove ? Buffer.byteLength(prefix) : 0;
}
