import { describe, expect, it } from 'vitest';
import { packEntries, packTurns, unpackTurns } from './history.js';
import type { Entry } from './history.js';

const policy = {
  startsTurn: (text: string) => text.startsWith('user '),
};
function cost(s: string) {
  return new TextEncoder().encode(JSON.stringify(s)).length + 1;
}
// packTurns charges the serialized envelope base before pricing entries.
const base = new TextEncoder().encode('{"messages":[]}').length;

describe('packTurns', () => {
  it('retains whole turns, newest first, within the budget', () => {
    const history = ['user one', 'agent one', 'user two', 'agent two'];
    const budget = base + cost('user two') + cost('agent two');
    expect(packTurns(history, budget, policy)).toEqual({ messages: ['user two', 'agent two'] });
  });

  it('keeps observations reindexed to the retained slice', () => {
    const history: Entry<{ tag: string }>[] = [
      'user one',
      { text: 'agent one', context: { tag: 'o1' } },
      'user two',
      { text: 'agent two', context: { tag: 'o2' } },
    ];
    // Only the second turn fits once its observation payload is priced in.
    const budget =
      base +
      cost('user two') +
      cost('agent two') +
      new TextEncoder().encode(JSON.stringify({ turn: 1, tag: 'o2' })).length +
      ',"observations":[]'.length;
    expect(packTurns(history, budget, policy)).toEqual({
      messages: ['user two', 'agent two'],
      observations: [{ turn: 1, tag: 'o2' }],
    });
  });

  it('never lets a context field named turn shadow the message index', () => {
    const context = { turn: 9, tag: 'x' };
    const history: Entry<{ turn: number; tag: string }>[] = [{ text: 'agent noted', context }, 'user two'];
    const packed = packEntries(history);
    expect(packed.observations).toEqual([{ turn: 0, tag: 'x' }]);
    // turn is reserved: the index wins on the wire and is consumed on restore.
    const restored = unpackTurns<{ turn: number; tag: string }>(packed);
    expect(restored[0]).toEqual({ text: 'agent noted', context: { tag: 'x' } });
  });

  it('returns empty messages for empty history', () => {
    expect(packTurns([], 100, policy)).toEqual({ messages: [] });
  });
});

describe('unpackTurns', () => {
  it('restores the entry list packTurns encoded, round-tripping contexts', () => {
    const history = [
      'user one',
      { text: 'agent one', context: { orders: [{ product: 'a' }] } },
      'user two',
      'event tap',
    ];
    const packed = packTurns(history, 100000, policy);
    const restored = unpackTurns(packed);
    expect(restored).toEqual(history);
    expect(unpackTurns({ messages: ['user one'] })).toEqual(['user one']);
  });
});

describe('envelope bound', () => {
  it('rejects a budget below the serialized envelope base', () => {
    const base = new TextEncoder().encode('{"messages":[]}').length;
    expect(() => packTurns(['user hi'], base - 1, policy)).toThrow(RangeError);
    expect(packTurns(['user hi'], base, policy)).toEqual({ messages: [] });
  });

  it('keeps observations when reindexed turns grow past single digits', () => {
    const history: Entry<{ tag: string }>[] = [
      'user req',
      ...Array.from({ length: 12 }, (_, i) => ({ text: `event ${i}`, context: { tag: `o${i}` } })),
    ];
    const budget =
      base +
      ',"observations":[]'.length +
      cost('user req') +
      history.slice(1).reduce((sum, entry) => {
        if (typeof entry === 'string') throw new Error('Expected an observation');
        const payload = JSON.stringify({ ...entry.context, turn: history.length });
        return sum + cost(entry.text) + new TextEncoder().encode(payload).length + 1;
      }, 0);
    const packed = packTurns(history, budget, policy);
    expect(packed.messages).toEqual(['user req', ...Array.from({ length: 12 }, (_, i) => `event ${i}`)]);
    expect(packed.observations?.length).toBe(12);
    expect(packed.observations?.[11]).toEqual({ turn: 12, tag: 'o11' });
    expect(new TextEncoder().encode(JSON.stringify(packed)).length).toBeLessThanOrEqual(budget);
  });

  it('reprices retained observations when a candidate turn shifts their indexes', () => {
    // An older 10-message turn is the next candidate after the newest turn;
    // accepting it shifts the retained observation's `turn` from 1 to 11 —
    // a digit of growth that must be priced into the candidate, or the final
    // serialization overflows and every observation is shed.
    const history: Entry<{ tag: string }>[] = [
      ...Array.from({ length: 10 }, (_, i) => `user old ${i}`),
      'user req',
      { text: 'agent reply', context: { tag: 'o' } },
    ];
    const candidates = {
      ...policy,
      startsTurn: (text: string) => text === 'user old 0' || text === 'user req',
    };
    const full = packTurns(history, Number.MAX_SAFE_INTEGER, candidates);
    const budget = new TextEncoder().encode(JSON.stringify(full)).length - 1;
    expect(packTurns(history, budget, candidates)).toEqual({
      messages: ['user req', 'agent reply'],
      observations: [{ turn: 1, tag: 'o' }],
    });
  });

  it('keeps the request when only its observation overflows the budget', () => {
    const history: Entry<{ tag: string }>[] = [
      'user old',
      'agent old',
      { text: 'user req', context: { tag: 'x'.repeat(200) } },
    ];
    // The request message fits; request plus observation does not — the
    // observation is dropped rather than the whole history.
    const exact = new TextEncoder().encode(JSON.stringify({ messages: ['user req'] })).length;
    expect(packTurns(history, exact, policy)).toEqual({ messages: ['user req'] });
  });
});

it('retains an observation-bearing request priced at its real envelope size', () => {
  const request = { text: 'user req', context: { tag: 'x' } };
  const history: Entry<{ tag: string }>[] = [request, 'discard '.repeat(50), ...Array(8).fill('older'), 'event kept'];
  // The exact serialized envelope for retaining just the request.
  const budget = new TextEncoder().encode(
    JSON.stringify({ messages: ['user req'], observations: [{ tag: 'x', turn: 0 }] }),
  ).length;
  expect(packTurns(history, budget, policy)).toEqual({
    messages: ['user req'],
    observations: [{ tag: 'x', turn: 0 }],
  });
});

it('budgets exact UTF-8 bytes when shifted observation turn indexes cross 2-digit and 3-digit boundaries', () => {
  const history: Entry<{ tag: string }>[] = [];
  for (let i = 0; i < 60; i++) {
    history.push('user ' + i);
    history.push({ text: '回答 "🍷"\n' + i, context: { tag: 'obs-' + i } });
  }
  const full = {
    messages: history.map(entry => (typeof entry === 'string' ? entry : entry.text)),
    observations: history.flatMap((entry, turn) => (typeof entry === 'string' ? [] : [{ ...entry.context, turn }])),
  };
  const exactBudget = new TextEncoder().encode(JSON.stringify(full)).length;
  const packed = packTurns(history, exactBudget, policy);
  expect(packed).toEqual(full);
  const tighter = packTurns(history, exactBudget - 1, policy);
  expect(tighter.messages.length).toBe(history.length - 2);
  expect(new TextEncoder().encode(JSON.stringify(tighter)).length).toBeLessThanOrEqual(exactBudget - 1);
  expect(tighter.observations?.length).toBe(59);
});

it('keeps recent evidence when shifting its turn changes the serialized context', () => {
  const context = {
    toJSON(this: { turn: number }) {
      return { turn: this.turn, tag: this.turn === 3 ? 'x'.repeat(200) : 'ok' };
    },
  };
  const history = ['user 1', 'reply', 'user 2', { text: 'answer', context }];
  expect(JSON.parse(JSON.stringify(packTurns(history, 110, policy)))).toEqual({
    messages: ['user 2', 'answer'],
    observations: [{ turn: 1, tag: 'ok' }],
  });
});
