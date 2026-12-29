// Offline, read-only decisions. Inputs are supplied meanings, never model outputs.
import { fileURLToPath } from 'node:url';
import { decide } from './probe.mjs';
import { questions, references, renderings } from './choices.mjs';
import { batches, explain, labels, receipts } from './limits.mjs';

const hold = null;

function* focus() {
  // Independent truth table for complete rooms, indexed by available count.
  const tables = { notAll: 'TTTF', none: 'TFFF', notOne: 'TFTT' };
  for (const a of '01?')
    for (const b of '01?')
      for (const c of '01?') {
        const states = a + b + c;
        const worlds = ['000', '001', '010', '011', '100', '101', '110', '111'].filter(w =>
          [...w].every((v, i) => states[i] === '?' || states[i] === v),
        );
        for (const [op, table] of Object.entries(tables)) {
          const truths = new Set(worlds.map(w => table[w.split('1').length - 1]));
          const gold = truths.size === 1 ? [...truths][0] : hold;
          const flat = decide('none', states);
          const inner = decide(op === 'notAll' ? 'all' : op === 'notOne' ? 'one' : 'some', states);
          yield {
            input: { states, op },
            gold,
            variants: {
              flat: flat === 'U' ? hold : flat,
              scoped: inner === 'U' ? hold : inner === 'T' ? 'F' : 'T',
            },
          };
        }
      }
}

function net(rows, target, positional) {
  let total = 0;
  for (const { mentions, senderIndex, amount } of rows) {
    if (!mentions.includes(target)) continue;
    if (!positional && senderIndex === null) return hold;
    const sender = positional ? 0 : senderIndex;
    if (mentions[sender] === target) total -= amount;
    if (mentions[1 - sender] === target) total += amount;
  }
  return total;
}

function* roles() {
  // The signed ledger defines gold independently of mention order.
  for (const first of [0, 1, null])
    for (const second of [0, 1, null]) {
      for (const target of ['A', 'B', 'C']) {
        const rows = [
          { mentions: ['A', 'B'], senderIndex: first, amount: 30 },
          { mentions: ['B', 'C'], senderIndex: second, amount: 10 },
        ];
        const ledger = [
          [
            { A: -30, B: 30 },
            { A: 30, B: -30 },
            { A: null, B: null },
          ][first ?? 2],
          [
            { B: -10, C: 10 },
            { B: 10, C: -10 },
            { B: null, C: null },
          ][second ?? 2],
        ];
        const gold = ledger.some(l => l[target] === null) ? hold : ledger.reduce((sum, l) => sum + (l[target] ?? 0), 0);
        yield {
          input: { rows, target },
          gold,
          variants: {
            mentionOrder: net(rows, target, true),
            directed: net(rows, target, false),
          },
        };
      }
    }
}

function* premise() {
  // Why was booking A cancelled in revision 2? Only a receipt for that
  // event is evidence of its cause. Current activity alone says nothing about history.
  const fixtures = [
    ['cancelled', 'A', 2, 'weather', 'weather'],
    ['cancelled', 'A', 2, null, 'reason unknown'],
    ['cancelled', 'A', 1, 'weather', 'reason unknown'],
    ['cancelled', 'B', 2, 'weather', 'reason unknown'],
    ['ruled out', 'A', 1, 'weather', 'false premise'],
    ['ruled out', 'B', 2, 'weather', 'false premise'],
    ['unknown', 'B', 2, 'weather', null],
    ['unknown', 'A', 1, 'weather', null],
    ['unknown', 'A', 2, null, null],
    ['ruled out', 'A', 2, 'weather', null],
    ['cancelled', 'A', 2, 'staff', 'staff'],
  ];
  for (const [event, id, revision, reason, gold] of fixtures) {
    const linked = id === 'A' && revision === 2 && reason !== null;
    const checked = explain(event, linked ? reason : null);
    yield {
      input: { event, id, revision, reason },
      gold,
      variants: {
        assume: reason ?? 'reason unknown',
        eventOnly:
          event === 'cancelled' ? (reason ?? 'reason unknown') : event === 'ruled out' ? 'false premise' : hold,
        linked: checked,
      },
    };
  }
}

function* ellipsis() {
  // "And tomorrow?" Only the date is supplied by the fragment.
  const frames = {
    a: ['availability', 'A', 2, 'accepted'],
    b: ['availability', 'B', 2, 'accepted'],
    c: ['availability', 'A', 4, 'accepted'],
    d: ['price', 'A', 2, 'accepted'],
    r: ['availability', 'B', 4, 'rejected'],
    w: ['book', 'A', 2, 'accepted'],
  };
  const fixtures = [
    ['a', 'availability/A/2/tomorrow'],
    ['c', 'availability/A/4/tomorrow'],
    ['d', 'price/A/2/tomorrow'],
    ['ar', 'availability/A/2/tomorrow'],
    ['ab', null],
    ['ba', null],
    ['ac', null],
    ['ad', null],
    ['aa', 'availability/A/2/tomorrow'],
    ['r', null],
    ['w', null],
    ['aw', null],
    ['', null],
  ];
  for (const [ids, gold] of fixtures) {
    const candidates = [...ids].map(id => frames[id]);
    const bind = frame => [...frame.slice(0, 3), 'tomorrow'].join('/');
    const safe = candidates.filter(([op, , , status]) => op !== 'book' && status === 'accepted');
    const unique = new Set(safe.map(bind));
    yield {
      input: { candidates, date: 'tomorrow' },
      gold,
      variants: {
        last: candidates.length ? bind(candidates.at(-1)) : hold,
        lastAllowed: safe.length ? bind(safe.at(-1)) : hold,
        unique: unique.size === 1 && !candidates.some(([op]) => op === 'book') ? [...unique][0] : hold,
      },
    };
  }
}

function* discourse() {
  // + open, - close, ! abandon thread, ~ aside, @ explicit return.
  // A/B/C are question IDs. A bare fragment needs one live question.
  const fixtures = [
    ['+A', 'A'],
    ['+A ~B', 'A'],
    ['+A +B', null],
    ['+A +B -B', 'A'],
    ['+A +B -A', 'B'],
    ['+A +B @A', 'A'],
    ['+A -A @A', null],
    ['+A ! ~B', null],
    ['+A ! +B @A', null],
    ['+A +B @B', 'B'],
    ['+A +B -B -A', null],
    ['+A +B +C -C', null],
    ['+A +B -B ~C', 'A'],
  ];
  for (const [trace, gold] of fixtures) {
    const open = new Set();
    let latest = hold;
    let explicit = hold;
    for (const token of trace.split(' ')) {
      const [op, id] = token;
      if (op === '+') open.add(id);
      if (op === '-') open.delete(id);
      if (op === '!') open.clear();
      if (op === '@') explicit = id;
      if (id) latest = id;
    }
    const live = [...open];
    const scoped = explicit ? (open.has(explicit) ? explicit : hold) : live.length === 1 ? live[0] : hold;
    yield {
      input: { trace },
      gold,
      variants: {
        latest,
        stack: live.at(-1) ?? hold,
        scoped,
      },
    };
  }
}

export function* audit() {
  const suites = {
    focus,
    roles,
    premise,
    ellipsis,
    discourse,
    references,
    questions,
    renderings,
    limit1: () => questions(1),
    limit2: () => questions(2),
    labels,
    receipts,
  };
  for (const size of [1, 2, 4, 8, 16]) suites['batch' + size] = () => batches(size);
  for (const [suite, generate] of Object.entries(suites)) {
    let id = 0;
    for (const { input, gold, variants, costs } of generate()) {
      id++;
      for (const [method, answer] of Object.entries(variants)) {
        const outcome =
          answer === gold
            ? gold === hold
              ? 'correctHold'
              : 'correct'
            : answer === hold
              ? 'miss'
              : gold === hold
                ? 'overclaim'
                : 'wrong';
        yield { suite, id, input, gold, method, answer, outcome, ...costs?.[method] };
      }
    }
  }
}

export function summarize() {
  const results = {};
  for (const { suite, method, outcome, turns, bytes } of audit()) {
    const group = (results[suite] ??= {});
    const stats = (group[method] ??= { correct: 0, correctHold: 0, miss: 0, overclaim: 0, wrong: 0 });
    stats[outcome]++;
    if (turns !== undefined) stats.turns = (stats.turns ?? 0) + turns;
    if (bytes !== undefined) stats.bytes = (stats.bytes ?? 0) + bytes;
  }
  return results;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv[2] === 'audit') {
    for (const row of audit()) console.log(JSON.stringify(row));
  } else console.log(JSON.stringify(summarize(), null, 2));
}
