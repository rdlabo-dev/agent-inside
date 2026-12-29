import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { catalog, services } from './catalog.mjs';
import { question, previous } from './language.mjs';
import { gradeKey } from './key.mjs';

const workflows = ['detail', 'linked', 'table', 'control'];
const contrasts = [
  ['edition', 'unit', 'label'],
  ['assignment', 'chain', 'gap'],
  ['boundary', 'rank', 'coverage'],
  ['correction', 'withdrawal', 'exclusion'],
];

function design(d, l, w) {
  const half = Number(d >= 3),
    slot = d % 3;
  const sub = (slot + w + l) % 3;
  const vary = w < 2 ? 0 : ((slot + 2 + l) % 3) & 1;
  const menu = half ^ (w & 1) ^ vary ^ (slot & 1);
  const large = menu ^ l ^ (sub & 1);
  return {
    workflow: workflows[w],
    kind: contrasts[w][sub],
    lang: l === 0 ? 'ja' : 'en',
    toolsN: menu ? 8 : 4,
    size: w === 2 ? (large ? 60 : 6) : 0,
    reverse: Boolean(half ^ l ^ (w >> 1) ^ Number(slot !== 0)),
    alternate: Boolean(half ^ (w === 1 ? 0 : l)),
    lower: Boolean(half),
    positive: Boolean(half ^ l),
  };
}

function randomSource(seed) {
  let state = seed;
  return bound => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return Math.floor((state / 2 ** 32) * bound);
  };
}

function shuffle(input, random) {
  const a = input.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = random(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function source(random) {
  const used = new Set();
  return function code() {
    let id;
    do {
      const letters = Array.from({ length: 3 }, () => String.fromCharCode(65 + random(26)));
      id = letters.join('') + String(100 + random(900));
    } while (used.has(id));
    used.add(id);
    return id;
  };
}

const labels = [
  'Aster',
  'Birch',
  'Cedar',
  'Dune',
  'Elm',
  'Fern',
  'Grove',
  'Hazel',
  'Iris',
  'Jade',
  'Kite',
  'Linden',
  'Moss',
  'Nectar',
  'Oak',
  'Pearl',
  'Quartz',
  'Reed',
  'Slate',
  'Thyme',
  'Umber',
  'Vale',
  'Willow',
  'Yarrow',
  'Zinc',
];

// Each first-read position occurs equally often, up to one when 44 is divided by eight.
// Draw independent permutations for shared reads, changed sources and one-sided reads.
function positionDraw(random) {
  const remaining = new Map();
  return (n, group) => {
    const key = n + group;
    if (!remaining.get(key)?.length)
      remaining.set(
        key,
        shuffle(
          Array.from({ length: n }, (_, i) => i),
          random,
        ),
      );
    return remaining.get(key).pop();
  };
}

function orderMenu(menu, p, draw) {
  const place = (key, position) => {
    const i = menu.indexOf(key);
    [menu[i], menu[position]] = [menu[position], menu[i]];
  };
  if (p.kind === 'edition' || p.kind === 'exclusion') {
    place('current', draw(menu.length, 'split'));
    place('archive', draw(menu.length, 'split'));
  } else {
    const group = p.workflow === 'control' ? 'single' : 'shared';
    const role =
      p.workflow === 'table' ? 'list' : p.workflow !== 'linked' ? 'current' : p.kind === 'chain' ? 'batch' : 'lookup';
    place(role, draw(menu.length, group));
  }
}

function fixture(d, p, random, code, draw) {
  const { measure, gate, flag } = d;
  const step = d.units[2];
  const threshold = 30 + random(36);
  const entry = () => ({
    [d.code]: code(),
    label: labels[random(labels.length)],
    [measure]: (3 + random(40)) * step,
    [gate]: threshold + random(21) - 10,
    [flag]: !!random(2),
  });
  const past = r => ({ ...r, [measure]: r[measure] + step * (1 + random(3)) });
  const names = shuffle(labels, random);
  const quantities = shuffle(
    Array.from({ length: 40 }, (_, i) => 2 + i),
    random,
  );
  const cards = Array.from({ length: 3 }, (_, i) => ({
    ...entry(),
    label: names[i],
    [measure]: step * quantities[i],
  }));
  const tickets = cards.map(() => code()),
    batches = cards.map(() => code());
  const register = code();
  const records = Array.from({ length: p.size || 6 }, entry);
  for (let i = 0; i < 3; ++i) records[i][gate] = threshold + i - 1;
  records[0][flag] = true;
  records[1][flag] = false;
  if (p.kind === 'rank') {
    const low = 3 + random(6),
      high = 35 + random(6);
    const ends = [low, low, high, high, low - 1, high + 1];
    for (const [i, r] of records.entries()) {
      r[measure] = step * (ends[i] ?? low + 1 + random(high - low - 1));
      if (i < 6) r[flag] = i < 4 ? p.positive : !p.positive;
    }
  }
  const rows = shuffle(records, random);
  if (p.kind === 'rank') {
    const eligible = rows.filter(r => r[flag] === p.positive).map(r => r[measure]);
    for (const [i, extreme] of [Math.min(...eligible), Math.max(...eligible)].entries()) {
      const [a, b] = rows.filter(r => r[measure] === extreme);
      const earlier = i === 0 ? p.lower : p.alternate;
      if (a[d.code] < b[d.code] !== earlier) [a[d.code], b[d.code]] = [b[d.code], a[d.code]];
    }
  }

  const endpoints = services(d);
  const core = {
    linked: ['lookup', 'batch', 'current', 'change'],
    table: ['list', 'pastList', 'current', 'change'],
  }[p.workflow] ?? ['current', 'archive', 'list', 'change'];
  const menu = shuffle(p.toolsN === 8 ? Object.keys(endpoints) : core, random);
  orderMenu(menu, p, draw);
  const tools = Object.fromEntries(menu.map(k => [endpoints[k].name, endpoints[k].def]));
  const initial = [];
  function add(k, args, value) {
    if (menu.includes(k)) initial.push({ name: endpoints[k].name, args, value });
  }
  for (const [i, card] of cards.entries()) {
    const args = { [d.code]: card[d.code] };
    add('current', args, card);
    add('archive', args, past(card));
    add('lookup', { ticket: tickets[i] }, { [d.code]: card[d.code] });
    add('pastLookup', { ticket: tickets[i] }, { [d.code]: cards[(i + 1) % 3][d.code] });
    add('batch', { batch: batches[i] }, { ticket: tickets[i] });
  }
  add('list', { register }, { complete: true, [d.list]: rows });
  add('pastList', { register }, { complete: true, [d.list]: rows.map(past) });
  const store = shuffle(initial, random);
  const ids = cards.map(r => r[d.code]);
  return { tools, store, ids, tickets, batches, register, threshold, newLabel: names[3] };
}

function observation(d, p, f) {
  const store = structuredClone(f.store);
  if (!p.second) return store;
  const def = services(d);
  const read = (k, v) => store.find(c => c.name === def[k].name && Object.values(c.args)[0] === v);
  if (p.kind === 'label') read('current', f.ids[0]).value.label = f.newLabel;
  if (p.kind === 'assignment') read('lookup', f.tickets[0]).value[d.code] = f.ids[1];
  if (p.kind === 'gap') {
    if (p.alternate) read('lookup', f.tickets[0]).value[d.code] = null;
    else read('current', f.ids[0]).value = { unavailable: true };
  }
  if (p.kind === 'coverage') {
    const page = read('list', f.register).value;
    if (p.alternate) page.complete = false;
    else page[d.list][0][d.flag] = null;
  }
  return store;
}

export function make() {
  const random = randomSource(6069648);
  const code = source(random);
  const draw = positionDraw(randomSource(726049));
  const slots = catalog.flatMap((d, i) => [0, 1].flatMap(l => workflows.map((_, w) => ({ d, spec: design(i, l, w) }))));
  const cases = [],
    gold = {};
  for (const { d, spec } of shuffle(slots, random)) {
    const pair = 'v' + String(1 + cases.length / 2).padStart(3, '0');
    const f = fixture(d, spec, random, code, draw);
    for (const suffix of ['a', 'b']) {
      const uid = pair + suffix;
      const p = { ...spec, second: (suffix === 'b') !== spec.reverse };
      const { workflow, kind, lang, toolsN, size } = p;
      const format = kind === 'label' ? 'free' : kind === 'correction' && p.second ? 'ask' : 'fixed';
      const task = {
        uid,
        pair,
        domain: d.domain,
        lang,
        workflow,
        kind,
        format,
        q: question(d, p, f),
        tools: f.tools,
        store: observation(d, p, f),
        toolsN,
        size,
      };
      if (kind === 'correction') task.history = previous(d, p, f);
      cases.push(task);
      gold[uid] = gradeKey(task, d, p, f);
    }
  }
  return { cases, gold };
}

export function files() {
  const { cases, gold } = make();
  return {
    'holdout.json': JSON.stringify(cases) + '\n',
    'holdout.gold.json': JSON.stringify(gold, null, 2) + '\n',
  };
}

if (import.meta.main) {
  if (process.argv.length !== 3) throw new Error('Usage: node build.mjs <new-directory>');
  const directory = process.argv[2];
  const contents = files();
  mkdirSync(directory);
  for (const [name, data] of Object.entries(contents)) writeFileSync(join(directory, name), data, { flag: 'wx' });
}
