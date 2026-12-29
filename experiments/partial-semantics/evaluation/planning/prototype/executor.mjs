import { readFileSync } from 'node:fs';
import { isDeepStrictEqual as same } from 'node:util';
const wasm = new WebAssembly.Instance(
  new WebAssembly.Module(readFileSync(new URL('../../../dist/plan.wasm', import.meta.url))),
).exports;
function compare(a, b) {
  return a === b ? 0 : a < b ? -1 : 1;
}
function has(obj, key) {
  return typeof key === 'string' && Object.hasOwn(obj, key);
}
function object(x) {
  return x !== null && typeof x === 'object' && !Array.isArray(x);
}
function atom(x) {
  return (
    typeof x === 'boolean' || (typeof x === 'string' && x.length > 0 && x.length <= 4096) || Number.isSafeInteger(x)
  );
}
function field(x) {
  return typeof x === 'string' && x.length > 0 && x.length <= 128;
}
function tuple(a, n) {
  return Array.isArray(a) && a.length === n;
}
const keys = [
  'list',
  'complete',
  'id',
  'where',
  'logic',
  'basis',
  'sort',
  'take',
  'distinct',
  'aggregate',
  'convert',
  'select',
  'render',
];
const aggregations = ['count', 'sum', 'min', 'max', 'avg'];
const functions = {
  eq: (x, y) => x === y,
  ne: (x, y) => x !== y,
  lt: (x, y) => x < y,
  lte: (x, y) => x <= y,
  gt: (x, y) => x > y,
  gte: (x, y) => x >= y,
  in: (x, y) => y.includes(x),
  contains: (x, y) => x.includes(y),
};
function predicate([k, op, v], item) {
  const test = functions[op.replace(/^!/, '')](item[k], v);
  return op.startsWith('!') ? !test : test;
}
const scales = {
  mm: ['length', 1],
  cm: ['length', 10],
  m: ['length', 1000],
  km: ['length', 1000000],
  g: ['mass', 1],
  kg: ['mass', 1000],
  s: ['time', 1],
  min: ['time', 60],
  h: ['time', 3600],
};
function syntax(p) {
  if (!object(p) || Object.keys(p).some(k => !keys.includes(k))) return false;
  const {
    list,
    complete,
    id,
    where = [],
    logic = 'and',
    basis,
    sort,
    take,
    distinct = false,
    aggregate,
    convert,
    select = [],
    render,
  } = p;
  return (
    [list, complete, id].every(k => k === undefined || field(k)) &&
    Array.isArray(where) &&
    where.length <= 8 &&
    where.every(
      c =>
        tuple(c, 3) &&
        field(c[0]) &&
        typeof c[1] === 'string' &&
        has(functions, c[1].replace(/^!/, '')) &&
        (c[1].replace(/^!/, '') === 'in'
          ? Array.isArray(c[2]) && c[2].length > 0 && c[2].length <= 32 && c[2].every(atom)
          : atom(c[2])),
    ) &&
    (logic === 'and' || (logic === 'or' && where.length > 0)) &&
    (basis === undefined || (tuple(basis, 2) && field(basis[0]) && atom(basis[1]))) &&
    (sort === undefined || (tuple(sort, 2) && field(sort[0]) && ['asc', 'desc'].includes(sort[1]))) &&
    (take === undefined || (Number.isSafeInteger(take) && take > 0 && take <= 1000 && sort !== undefined)) &&
    typeof distinct === 'boolean' &&
    (aggregate === undefined ||
      (Array.isArray(aggregate) &&
        aggregations.includes(aggregate[0]) &&
        (aggregate[0] === 'count' ? aggregate.length === 1 : aggregate.length === 2 && field(aggregate[1])))) &&
    (convert === undefined || (tuple(convert, 3) && convert.every(field))) &&
    Array.isArray(select) &&
    select.length <= 12 &&
    select.every(field) &&
    new Set(select).size === select.length &&
    (select.length > 0 || !!aggregate) &&
    ['model', 'scalar', 'list', 'table'].includes(render)
  );
}
function type(cols, k) {
  return has(cols, k) && typeof cols[k][0] === 'string' ? cols[k][0].replace('?', '') : '';
}
function schema(p, def) {
  if (!def || def.blocked) return;
  const { list, id, complete, aggregate, convert, where = [], sort, basis, select = [], distinct, render } = p;
  let cols = def.output;
  if (list) {
    if (
      !has(cols, list) ||
      !object(cols[list][0]) ||
      type(cols, complete) !== 'boolean' ||
      Object.values(cols).filter(x => x[0] === 'boolean').length !== 1
    )
      return;
    cols = cols[list][0];
    if (type(cols, id) !== 'string') return;
  } else if (
    id ||
    complete ||
    aggregate ||
    where.length ||
    sort ||
    basis ||
    distinct ||
    Object.values(cols).some(d => object(d[0]))
  )
    return;
  if (!select.every(k => type(cols, k)) || (!aggregate && render === 'list' && select.length !== 1)) return;
  if (sort && !['number', 'string'].includes(type(cols, sort[0]))) return;
  if (basis && type(cols, basis[0]) !== typeof basis[1]) return;
  if (aggregate && aggregate[0] !== 'count' && type(cols, aggregate[1]) !== 'number') return;
  if (convert) {
    const [k, a, b] = convert;
    if (
      type(cols, k) !== 'number' ||
      !has(scales, a) ||
      !has(scales, b) ||
      scales[a][0] !== scales[b][0] ||
      !new RegExp('(?:^|[^A-Za-z])' + a + '(?:[^A-Za-z]|$)').test(cols[k][1]) ||
      !(aggregate ? aggregate[1] === k : select.includes(k))
    )
      return;
  }
  for (const [k, operator, v] of where) {
    const t = type(cols, k),
      op = operator.replace(/^!/, '');
    if (!(Array.isArray(v) ? v : [v]).every(x => t === typeof x)) return;
    if ((op === 'contains' && t !== 'string') || (!['eq', 'ne', 'in'].includes(op) && t === 'boolean')) return;
  }
  return cols;
}
function integer(x) {
  return Number.isSafeInteger(Number(x));
}
function convertValue(x, conv) {
  if (!conv) return x;
  const [, a, b] = conv,
    y = BigInt(x) * BigInt(scales[a][1]),
    d = BigInt(scales[b][1]);
  if (y % d === 0n && integer(y / d)) return Number(y / d);
}
function run(p, cols, data) {
  const {
    list,
    id,
    complete,
    aggregate,
    convert,
    where = [],
    logic = 'and',
    basis,
    sort,
    take = 1000,
    select = [],
    render,
    distinct,
  } = p;
  if (!object(data) || data.unavailable === true) return;
  if (list && (data[complete] !== true || !Array.isArray(data[list]) || data[list].length > 1000)) return;
  const src = list ? data[list] : [data];
  const needed = new Set([...(list ? [id] : []), ...where.map(c => c[0])]);
  const output = new Set([
    ...select,
    ...(aggregate?.[1] ? [aggregate[1]] : []),
    ...(sort ? [sort[0]] : []),
    ...(basis ? [basis[0]] : []),
  ]);
  const ok = (r, k) => has(r, k) && atom(r[k]) && typeof r[k] === type(cols, k);
  const rows = new Map(),
    order = [];
  for (const r of src) {
    if (!object(r) || ![...needed].every(k => ok(r, k))) return;
    const key = list ? r[id] : '';
    if (rows.has(key)) {
      if (!distinct || !same(r, rows.get(key))) return;
      continue;
    }
    rows.set(key, r);
    if (sort && ok(r, sort[0])) order.push(r[sort[0]]);
  }
  const ordered = [...rows.keys()].sort(compare);
  const ranks = new Map([...new Set(order)].sort(compare).map((v, i) => [v, i]));
  const mem = new BigInt64Array(wasm.memory.buffer, wasm.offset(), ordered.length * 4);
  for (let i = 0; i < ordered.length; i++) {
    const row = rows.get(ordered[i]);
    let bits = 0;
    for (const [j, c] of where.entries()) if (predicate(c, row)) bits |= 1 << j;
    const chosen = logic === 'and' ? bits === (1 << where.length) - 1 : bits !== 0;
    if (chosen && (![...output].every(k => ok(row, k)) || (basis && row[basis[0]] !== basis[1]))) return;
    mem.set(
      [
        BigInt(bits),
        BigInt(sort ? (ranks.get(row[sort[0]]) ?? 0) : 0),
        chosen && aggregate?.[1] ? BigInt(row[aggregate[1]]) : 0n,
        BigInt(i),
      ],
      4 * i,
    );
  }
  const len = wasm.select(rows.size, BigInt((1 << where.length) - 1), logic === 'or', sort?.[1] === 'desc', take);
  const selected = Array.from({ length: len }, (_, i) => rows.get(ordered[Number(mem[i * 4 + 3])]));
  const evidence = [...new Set([...needed, ...output])];
  const project = (r, ks) => Object.fromEntries(ks.map(k => [k, r[k]]));
  const proof = selected.map(r => project(r, evidence));
  let facts, text;
  if (aggregate) {
    const [op, field] = aggregate;
    const sum = wasm.aggregate(len, op === 'avg' ? 2 : aggregations.indexOf(op) + 1);
    if (!integer(sum) || (op === 'avg' && (!len || sum % BigInt(len)))) return;
    const number = convertValue(Number(op === 'avg' ? sum / BigInt(len) : sum), convert);
    if (number === undefined) return;
    facts = { operation: op, field, value: number };
    if (render === 'scalar') text = String(number);
  } else {
    const items = selected.map(r => project(r, select));
    if (convert)
      for (const r of items) {
        const k = convert[0];
        r[k] = convertValue(r[k], convert);
        if (r[k] === undefined) return;
      }
    facts = { items };
    const cells = items.map(item => select.map(k => String(item[k])));
    if (render === 'scalar' && cells.length === 1 && select.length === 1) text = cells[0][0];
    if ((render === 'table' || render === 'list') && cells.every(row => row.every(c => !/[,\r\n"]/.test(c))))
      text = cells.map(row => row.join(',')).join(render === 'table' ? '\n' : ',') || 'NONE';
  }
  if (convert) facts.unit = convert[2];
  if (text !== undefined && text.length > 16384) return;
  return { facts, text, proof, ids: list ? selected.map(r => r[id]) : [] };
}
export function evaluatePlan(plan, def, value) {
  if (!syntax(plan)) return { state: 'syntax' };
  const cols = schema(plan, def);
  if (!cols) return { state: 'schema' };
  const result = run(plan, cols, value);
  return result ? { state: 'ok', ...result } : { state: 'evidence' };
}
