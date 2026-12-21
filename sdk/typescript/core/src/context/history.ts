// A context field named `turn` is reserved for the envelope's message index;
// it cannot be expressed as observation context.
/** A message with optional context. The envelope reserves the turn index. */
export type Entry<T> = string | { text: string; context: Omit<T, 'turn'> };

// The packed request body this module owns: messages is the retained dialogue
// and observations carries the non-string context reindexed to that slice.
// `budget` measures the UTF-8 bytes of this object serialized as JSON.
/** Retained messages and observations indexed relative to those messages. */
export interface PackedTurns<T extends object> {
  messages: string[];
  /** Each message index may have at most one observation. */
  observations?: ({ turn: number } & Omit<T, 'turn'>)[];
}

const encoder = new TextEncoder();

function digitLength(value: number) {
  if (value < 10) return 1;
  if (value < 100) return 2;
  if (value < 1000) return 3;
  return String(value).length;
}

/** Retain whole turns and reindex observations within a serialized byte budget. */
export function packTurns<T extends object>(
  history: readonly Entry<T>[],
  budget: number,
  policy: {
    startsTurn(text: string, entry: Entry<T>, previous: Entry<T> | undefined): boolean;
  },
): PackedTurns<T> {
  const requested = budget;
  const envelopeBase = encoder.encode('{"messages":[]}').length;
  if (budget < envelopeBase) {
    throw new RangeError(`packTurns requires a budget of at least ${envelopeBase} bytes`);
  }
  budget -= envelopeBase;
  const entries = history.map(entry => (typeof entry === 'string' ? entry : entry.text));
  function obsPayloadPrice(entry: Exclude<Entry<T>, string>, turn: number) {
    const payload = JSON.stringify({ ...entry.context, turn });
    return encoder.encode(payload).length;
  }
  function obsShiftDelta(entry: Exclude<Entry<T>, string>, from: number, to: number) {
    return (
      // A custom serializer can use the reindexed turn to change the entire payload.
      !Object.hasOwn(entry.context, 'toJSON')
        ? digitLength(to) - digitLength(from)
        : obsPayloadPrice(entry, to) - obsPayloadPrice(entry, from)
    );
  }
  const obsPrice = (entry: Exclude<Entry<T>, string>, turn: number, firstObservation: boolean) =>
    obsPayloadPrice(entry, turn) + (firstObservation ? ',"observations":[]'.length : 1);
  const costs = entries.map(
    (entry, i) => encoder.encode(JSON.stringify(entry)).length + Number(i < entries.length - 1),
  );
  const starts = entries.flatMap((text, i) => (policy.startsTurn(text, history[i]!, history[i - 1]) ? [i] : []));
  let first = entries.length;
  let end = entries.length;
  // Context-carrying entries already retained, with their `turn` index in
  // the current retained slice. Prepending a candidate turn shifts each by
  // that turn's message count, and the digit growth is priced into the
  // candidate — otherwise the final serialization could overflow and shed
  // every observation.
  const retainedObs: { entry: Exclude<Entry<T>, string>; turn: number }[] = [];
  for (const start of starts.reverse()) {
    const candidateLength = first - start;
    let cost = 0;
    let hasEvidence = retainedObs.length > 0;
    for (let i = start; i < first; i++) {
      cost += costs[i]!;
      const entry = history[i]!;
      if (typeof entry !== 'string') {
        // The observation's reindexed `turn` within this candidate turn.
        cost += obsPrice(entry, i - start, !hasEvidence);
        hasEvidence = true;
      }
    }
    // Reprice the retained observations at their shifted `turn` indexes.
    for (const obs of retainedObs) {
      cost += obsShiftDelta(obs.entry, obs.turn, obs.turn + candidateLength);
    }
    if (cost > budget) {
      // If the newest turn overflows, keep just its request when possible.
      if (first === entries.length) {
        first = start;
        end = start + 1;
      }
      break;
    }
    first = start;
    budget -= cost;
    for (const obs of retainedObs) {
      obs.turn += candidateLength;
    }
    retainedObs.unshift(
      ...history
        .slice(start, start + candidateLength)
        .flatMap((entry, i) => (typeof entry === 'string' ? [] : [{ entry, turn: i }])),
    );
  }
  const kept = history.slice(first, end);
  const packed = packEntries(kept);
  if (encoder.encode(JSON.stringify(packed)).length <= requested) return packed;
  const { messages } = packed;
  return encoder.encode(JSON.stringify({ messages })).length <= requested ? { messages } : { messages: [] };
}

// Check the entire envelope before role filtering or projecting any evidence.
export function indexObservations<T extends { turn: number }>(rows: readonly T[] = []) {
  const index = new Map<number, T>();
  for (const row of rows) {
    const { turn } = row;
    if (index.has(turn)) throw new RangeError('Duplicate observation turn: ' + turn);
    index.set(turn, row);
  }
  return index;
}

// Restore the entry list the packed envelope encodes: each observation
// reattaches to its turn's message. The inverse of packTurns.
/** Reattach observations to the messages in a packed request. */
export function unpackTurns<T extends object>(packed: PackedTurns<T>): Entry<T>[] {
  const contexts = indexObservations(packed.observations);
  return packed.messages.map((text, index) => {
    const row = contexts.get(index);
    if (!row) return text;
    const { turn, ...context } = row;
    return { text, context: context as Omit<T, 'turn'> };
  });
}

// Encode an entry list into the envelope: each context-carrying entry becomes
// an observation keyed by its turn. No budget — packTurns applies budgets.
/** Encode entries as messages with observations indexed by turn. */
export function packEntries<T extends object>(entries: readonly Entry<T>[]): PackedTurns<T> {
  const observations = entries.flatMap((entry, turn) =>
    typeof entry === 'string' ? [] : [{ ...entry.context, turn }],
  );
  const messages = entries.map(entry => (typeof entry === 'string' ? entry : entry.text));
  return observations.length > 0 ? { messages, observations } : { messages };
}
