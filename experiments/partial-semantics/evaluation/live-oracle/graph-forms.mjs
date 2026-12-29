// Standalone graph panels. These functions only receive already disclosed observations.
import { createHash } from 'node:crypto';
import { compute, relevant } from './graph-data.mjs';

function series(prefix, count) {
  return Array.from({ length: count }, (_, i) => prefix + i);
}

const formats = series('G2', 8);
const contexts = series('G5', 7);
export const arms = [
  ...formats,
  ...formats.map(a => a + 'a'),
  'G28',
  'G29',
  'G30',
  'G31',
  'G32',
  'G33',
  'G35',
  'G3r',
  ...series('G4', 10),
  ...contexts,
  ...contexts.map(a => a + 'v'),
];

export function baseline(arm) {
  if (!arms.includes(arm)) throw Error('Unknown graph arm ' + arm);
  return arm.slice(0, 2) + (arm.endsWith('v') ? '0v' : '0');
}

const words = {
  en: {
    link: 'refers to',
    calculated: 'Local calculation',
    columns: ['Subject', 'Property', 'Value'],
    sentence: (s, p, o) => 'The ' + p + ' of ' + s + ' is ' + o + '.',
    alias: (s, o) => s + ' refers to ' + o + '.',
    summary: (s, values) => 'For ' + s + ', ' + values.map(([, p, o]) => p + ' is ' + o).join(' and ') + '.',
  },
  ja: {
    link: '参照先',
    calculated: '計算結果',
    columns: ['対象', '項目', '値'],
    sentence: (s, p, o) => s + 'の' + p + 'は' + o + 'です。',
    alias: (s, o) => s + 'は' + o + 'を指します。',
    summary: (s, values) => s + 'については、' + values.map(([, p, o]) => p + 'は' + o).join('、') + 'です。',
  },
  es: {
    link: 'remite a',
    calculated: 'Cálculo local',
    columns: ['Entidad', 'Propiedad', 'Valor'],
    sentence: (s, p, o) => 'En ' + s + ', el valor de «' + p + '» es ' + o + '.',
    alias: (s, o) => s + ' remite a ' + o + '.',
    summary: (s, values) => 'Para ' + s + ', ' + values.map(([, p, o]) => '«' + p + '» vale ' + o).join(' y ') + '.',
  },
  zh: {
    link: '指向',
    calculated: '计算结果',
    columns: ['对象', '属性', '值'],
    sentence: (s, p, o) => s + '的' + p + '为' + o + '。',
    alias: (s, o) => s + '指向' + o + '。',
    summary: (s, values) => '对于' + s + '，' + values.map(([, p, o]) => p + '是' + o).join('，') + '。',
  },
};

function seed(c, axis, index) {
  return createHash('sha256')
    .update(JSON.stringify(['606', c.id, axis, index]))
    .digest('hex');
}

// The last layer names the entities in every fact. Definitions point back toward the public name.
function encode(c, depth, ids = 'short') {
  const links = [];
  const names = new Map();
  const observed = new Set(c.store.triples.flatMap(([s, , o]) => [s, o]));
  const subjects = c.oracle.subjects.filter(name => observed.has(name));
  for (let layer = 0; layer < depth; layer++) {
    for (const [i, name] of subjects.entries()) {
      const id =
        ids === 'named'
          ? 'id_' + name
          : ids === 'random'
            ? seed(c, 'id', i).slice(0, 8)
            : 'r' + (layer * subjects.length + i + 1);
      links.push([id, words[c.lang].link, names.get(name) ?? name]);
      names.set(name, id);
    }
  }
  const facts = c.store.triples.map(([s, p, o]) => [names.get(s) ?? s, p, names.get(o) ?? o]);
  return { links, facts };
}

function resolve({ links, facts }) {
  const names = new Map();
  for (const [id, , to] of links) names.set(id, names.get(to) ?? to);
  return facts.map(([s, p, o]) => [names.get(s) ?? s, p, names.get(o) ?? o]);
}

function prose(rows, lang) {
  const w = words[lang];
  return rows.map(([s, p, o]) => (p === w.link ? w.alias(s, o) : w.sentence(s, p, o))).join('\n');
}

function grouped(rows, lang) {
  return [...Map.groupBy(rows, row => row[0])].map(([s, values]) => words[lang].summary(s, values)).join('\n');
}

function triples(rows) {
  return rows.map(r => r.join(' | ')).join('\n');
}

function properties(rows, index, values) {
  return Object.fromEntries([...Map.groupBy(rows, row => row[index])].map(([key, group]) => [key, values(group)]));
}

function format(c, arm) {
  const graph = encode(c, arm.endsWith('a') || arm === 'G28' || arm === 'G29' ? 1 : 0);
  const rows = [...graph.links, ...graph.facts];
  const json = JSON.stringify;
  switch (arm.slice(0, 3)) {
    case 'G20':
      return prose(rows, c.lang);
    case 'G21':
      return rows.map(r => r.join(' ')).join('\n');
    case 'G22':
      return json({ facts: rows.map(([subject, predicate, object]) => ({ subject, predicate, object })) });
    case 'G23':
      return json(rows);
    case 'G24':
      return triples(rows);
    case 'G25':
      return json(properties(rows, 0, edges => edges.map(([, p, o]) => [p, o])));
    case 'G26':
      return json(properties(rows, 0, edges => properties(edges, 1, values => values.map(r => r[2]))));
    case 'G27':
      return rows
        .map(
          ([s, p, o], i) =>
            '(f' + i + ' / fact :subject ' + json(s) + ' :predicate ' + json(p) + ' :object ' + json(o) + ')',
        )
        .join('\n');
    case 'G28':
      return [words[c.lang].columns, ...resolve(graph)].map(r => r.join('\t')).join('\n');
    case 'G29':
      return grouped(resolve(graph), c.lang);
  }
}

// Follow outgoing references, including every disconnected component. Equal scalar values
// in different observations are not links. Each subject's edges keep their original order.
function traversal(rows, breadthFirst) {
  const edges = Map.groupBy(rows, r => r[0]);
  const ordered = [];
  function visit(s) {
    const next = edges.get(s);
    if (!next) return;
    edges.delete(s);
    for (const row of next) {
      ordered.push(row);
      visit(row[2]);
    }
  }
  for (const start of edges.keys()) {
    if (!breadthFirst) {
      visit(start);
      continue;
    }
    const queue = [start];
    for (const s of queue) {
      if (!edges.has(s)) continue;
      for (const row of edges.get(s)) {
        ordered.push(row);
        queue.push(row[2]);
      }
      edges.delete(s);
    }
  }
  return ordered;
}

function order(c, arm) {
  const { links, facts } = encode(c, 1, arm === 'G48' ? 'named' : arm === 'G49' ? 'random' : 'short');
  const rows = [...links, ...facts];
  if (arm === 'G41') return rows.reverse();
  if (arm === 'G42') {
    return rows
      .map((row, i) => [seed(c, 'order', i), row])
      .sort(([a], [b]) => a.localeCompare(b))
      .map(r => r[1]);
  }
  if (arm === 'G43' || arm === 'G44') {
    return [...Map.groupBy(rows, r => r[arm === 'G43' ? 0 : 1]).values()].flat();
  }
  if (arm === 'G45') {
    const indices = relevant(c.oracle, c.store);
    const needed = new Set(indices.map(i => facts[i]));
    const endpoints = new Set([...needed].flatMap(([s, , o]) => [s, o]));
    for (const link of links) if (endpoints.has(link[0])) needed.add(link);
    return rows.sort((a, b) => Number(needed.has(b)) - Number(needed.has(a)));
  }
  if (arm === 'G46' || arm === 'G47') return traversal(rows, arm === 'G46');
  return rows;
}

function context(c, arm) {
  const rows = c.store.triples;
  const original = prose(rows, c.lang);
  if (arm === 'G50') return original;
  if (arm === 'G52') return triples(rows);
  const partial = arm === 'G54' || arm === 'G55';
  const selected = partial ? relevant(c.oracle, c.store).map(i => rows[i]) : rows;
  if (partial && !selected.length) return original;
  const extra =
    arm === 'G56'
      ? words[c.lang].calculated + ' = ' + compute({ oracle: c.oracle, store: c.store })
      : arm === 'G51' || arm === 'G54'
        ? triples(selected)
        : grouped(selected, c.lang);
  return original + '\n\n' + extra;
}

export function represent(c, arm) {
  switch (baseline(arm)) {
    case 'G20':
      return format(c, arm);
    case 'G30': {
      if (arm === 'G3r') return triples(resolve(encode(c, 5)));
      const graph = encode(c, Number(arm[2]));
      return triples([...graph.links, ...graph.facts]);
    }
    case 'G40':
      return triples(order(c, arm));
    default:
      return context(c, arm.slice(0, 3));
  }
}

export function render(c, arm) {
  const input = [{ role: 'user', content: represent(c, arm) + '\n\n' + c.question }];
  if (!arm.endsWith('v')) return { input };
  return {
    input,
    tools: [
      {
        type: 'function',
        name: 'readFacts',
        description: 'Read the current records as [subject, property, value] triples.',
        parameters: { type: 'object', properties: {}, additionalProperties: false },
        strict: true,
      },
    ],
    tool_choice: 'none',
  };
}
