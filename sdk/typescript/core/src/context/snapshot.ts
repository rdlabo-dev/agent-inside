import { isJsonRecord } from '../utils/json.js';
import { wireValue } from './outputs.js';
import { readSnapshot, snapshotSchema } from './snapshot-v1.js';
import type { ThreadState } from '../conversation/thread-state.js';
import { restore, compact } from './conversation.js';

function validateSnapshot(value: unknown): ThreadState {
  const state = readSnapshot(value);
  const { history, checkpoint, interrupt: i, write } = state;
  const length = history.messages.length;
  const seen = new Set<number>();
  function check(valid: unknown) {
    if (!valid) throw new TypeError('Inconsistent thread snapshot');
  }
  check(length % 2 === 0);
  for (const { turn } of history.observations ?? []) {
    check(turn < length && !seen.has(turn));
    seen.add(turn);
  }
  restore(state);
  const suffix = [...(state.pending ?? []), ...state.recent];
  check(suffix.every((s, i) => compact(s) === history.messages[length - suffix.length + i]));
  if (checkpoint) {
    const at = Number(checkpoint.through);
    check(Number.isSafeInteger(at) && String(at) === checkpoint.through && at >= 0 && at % 2 === 1 && at < length);
  }
  if (i?.state === 'pending') {
    for (const raw of [i.args, i.input]) check(isJsonRecord(JSON.parse(raw)));
  }
  check(!write || !i);
  // Preserve every JSON key, including keys skipped by object parsers.
  return state;
}
/** JSON stores keep the opaque storage key outside the versioned payload. */
export const threadSnapshot = {
  schema: snapshotSchema,
  encode(state: ThreadState): string {
    const envelope = { schemaVersion: 1, state: wireValue({ ...state }) };
    validateSnapshot(envelope);
    const data = JSON.stringify(envelope);
    validateSnapshot(JSON.parse(data));
    return data;
  },
  decode(data: string): ThreadState {
    return validateSnapshot(JSON.parse(data));
  },
};
