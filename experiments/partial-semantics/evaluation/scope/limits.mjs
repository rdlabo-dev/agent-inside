import { describe, renderings, templates } from './choices.mjs';

export function* labels() {
  yield* describe(
    [
      [
        ['A gate=B', '1', 'Cafe'],
        ['A', 'B', 'Cafe'],
        ['A', '1', 'Cafe'],
      ],
      [
        ['東京', '北', 'A "B"'],
        ['東京', '北', 'A "B"'],
        ['東京', '北', 'A\nB'],
      ],
    ],
    true,
  );
}

function readPhrase(line, words) {
  const [, room, date, state, evidence] = line.split(' ');
  return {
    room,
    available: state === words[1],
    day: date === words[3] ? 'today' : 'tomorrow',
    source: evidence === '(' + words[5] + ')' ? 'observed' : 'estimated',
  };
}

export function* batches(size) {
  const corpus = [...renderings()];
  for (let i = 0; i < corpus.length; i += size) {
    const chunk = corpus.slice(i, i + size);
    const language = chunk[0].input.language;
    const facts = chunk.map(r => r.input.fact);
    const variants = {};
    const costs = {};
    for (const method of ['json', 'labeled', 'qualified']) {
      const text = chunk.map((r, j) => r.costs[method === 'labeled' && j ? 'tuple' : method].text).join('\n');
      const lines = text.split('\n');
      const keys = method === 'labeled' ? lines.shift().split(',') : [];
      const decoded = lines.map(line => {
        if (method === 'qualified') return readPhrase(line, templates[language]);
        const value = JSON.parse(line);
        return keys.length ? Object.fromEntries(keys.map((key, j) => [key, value[j]])) : value;
      });
      variants[method] = JSON.stringify(decoded);
      costs[method] = { text, bytes: Buffer.byteLength(text) };
    }
    yield { input: { language, facts }, gold: JSON.stringify(facts), variants, costs };
  }
}

export function explain(event, reason) {
  if (event === 'unknown') return null;
  if (event === 'ruled out') return reason === null ? 'false premise' : null;
  return reason ?? 'reason unknown';
}

export function* receipts() {
  const staff = ['A', 2, 'staff'];
  const weather = ['A', 2, 'weather'];
  const fixtures = [
    [[staff, staff], 'staff'],
    [[staff, weather], null],
    [[staff, weather, staff], null],
    [[['B', 2, 'weather'], staff], 'staff'],
    [[['A', 1, 'staff'], weather], 'weather'],
    [[['A', 2, null], staff], 'staff'],
    [
      [
        ['A', 1, 'staff'],
        ['B', 2, 'weather'],
      ],
      'reason unknown',
    ],
  ];
  for (const [records, expected] of fixtures)
    for (const event of ['cancelled', 'ruled out', 'unknown']) {
      const gold =
        event === 'cancelled'
          ? expected
          : event === 'ruled out' && expected === 'reason unknown'
            ? 'false premise'
            : null;
      const orders = [records];
      if (records[0] !== records.at(-1)) orders.push([...records].reverse());
      for (const rows of orders) {
        const reasons = rows.filter(([id, rev, reason]) => id === 'A' && rev === 2 && reason !== null).map(r => r[2]);
        const first = explain(event, reasons[0] ?? null);
        const consistent = new Set(reasons).size > 1 ? null : first;
        yield { input: { event, rows }, gold, variants: { first, consistent } };
      }
    }
}
