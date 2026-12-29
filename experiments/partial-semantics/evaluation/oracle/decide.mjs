// Offline extract of T4, F1c and C4. Inputs are typed synthetic records and resolved roles.
// The caller supplies only available definitions and already disclosed observations.
import { isDeepStrictEqual as same } from 'node:util';

const predicates = {
  eq: (x, y) => x === y,
  gt: (x, y) => x > y,
  gte: (x, y) => x >= y,
  lt: (x, y) => x < y,
  lte: (x, y) => x <= y,
};

function present(x) {
  return x !== undefined && x !== null && x !== '' && (typeof x !== 'number' || Number.isSafeInteger(x));
}

function compare(a, b) {
  return a === b ? 0 : a < b ? -1 : 1;
}

function argumentsFor(sem, tools, name, receipts) {
  const tool = tools[name];
  if (!tool || tool.blocked || sem.banned.includes(name) || !sem.sources.includes(name)) return;
  const args = { ...sem.direct[name] };
  const duration = sem.dialog?.duration;
  if (duration) {
    const { hours, minutes, arg } = duration;
    if (!Number.isSafeInteger(hours) || hours < 0 || !Number.isSafeInteger(minutes) || minutes < 0 || minutes >= 60)
      return;
    args[arg] = hours * 60 + minutes;
  }
  for (const [from, field, to, arg] of sem.link?.bindings ?? []) {
    if (name !== to) continue;
    const source = receipts.filter(
      r => r.name === from && !r.value.unavailable && same(r.args, sem.direct[from] ?? {}),
    );
    if (source.length !== 1) return;
    const { value } = source[0];
    if (sem.link.required?.some(([f, key, v]) => f === from && value[key] !== v)) return;
    if (sem.link.bindings.some(([f, key]) => f === from && !present(value[key]))) return;
    args[arg] = value[field];
  }
  if (!same(Object.keys(tool.input).sort(), Object.keys(args).sort())) return;
  if (Object.entries(tool.input).every(([key, [type]]) => typeof args[key] === type && present(args[key]))) return args;
}

function tableAnswer(table, value) {
  const { list, id, complete, where, logic, basis, sort, take, result, unique, measure } = table;
  if (value[complete] !== true || !Array.isArray(value[list]) || !['and', 'or'].includes(logic)) return;
  if (sort && !['asc', 'desc'].includes(sort[1])) return;
  if (take !== undefined && (!sort || take <= 0 || !Number.isSafeInteger(take))) return;
  const seen = new Map();
  const matches = [];
  for (const item of value[list]) {
    const key = item[id];
    if (!present(key) || typeof key !== 'string') return;
    if (seen.has(key)) {
      if (!unique || !same(item, seen.get(key))) return;
      continue;
    }
    seen.set(key, item);
    const checks = where.map(([k, op, c]) =>
      present(item[k]) && typeof c === typeof item[k] && Object.hasOwn(predicates, op)
        ? predicates[op](item[k], c)
        : undefined,
    );
    // Unknown AND false is false. Unknown OR true is true. Otherwise a missing operand matters.
    if (checks.includes(undefined) && !checks.includes(logic === 'or')) return;
    const hit = logic === 'and' ? checks.every(Boolean) : checks.some(Boolean);
    if (hit && basis && item[basis[0]] !== basis[1]) return;
    if (hit) matches.push(item);
  }
  if (sort && matches.some(x => !present(x[sort[0]]) || typeof x[sort[0]] !== typeof matches[0][sort[0]])) return;
  const order = (a, b) =>
    (sort ? (sort[1] === 'asc' ? 1 : -1) * compare(a[sort[0]], b[sort[0]]) : 0) || compare(a[id], b[id]);
  const selected = matches.sort(order).slice(0, take);
  if (result === 'ids') return selected.map(r => r[id]).join(',') || 'NONE';
  if (result === 'count') return String(selected.length);
  if (result === 'sum' && selected.every(r => Number.isSafeInteger(r[measure]))) {
    const sum = selected.reduce((v, r) => v + BigInt(r[measure]), 0n);
    if (Number.isSafeInteger(Number(sum))) return String(sum);
  }
}

// An object proposes one initial read. A string finishes the turn. Undefined leaves it to the SDK.
export function decide({ sem, tools, lang }, receipts = [], prior = []) {
  const { sources, dialog, link, table } = sem;
  const first = sources[0];
  if (dialog?.missing) {
    const slot = tools[first]?.input[dialog.missing];
    if (!receipts.length && sources.length === 1 && slot?.[0] === 'string' && /date|day/i.test(slot[1]))
      return { en: 'Which date?', ja: '何日ですか？', es: '¿Qué fecha?', zh: '哪一天？' }[lang];
    return;
  }
  if (dialog?.when === 'prior') {
    if (receipts.length || prior.length !== 1 || !tools[first] || tools[first].blocked) return;
    const r = prior[0];
    if (r.name === first && same(r.args, sem.direct[first]) && present(r.value[dialog.result]))
      return String(r.value[dialog.result]);
    return;
  }
  if (!receipts.length) {
    const candidates = [];
    for (const name of Object.keys(tools)) {
      const args = argumentsFor(sem, tools, name, receipts);
      if (args) candidates.push({ name, args });
    }
    if (candidates.length === 1) return candidates[0];
    return;
  }
  if (sources.length !== receipts.length || new Set(receipts.map(r => r.name)).size !== receipts.length) return;
  for (const r of receipts) {
    const expected = argumentsFor(sem, tools, r.name, receipts);
    if (!expected || r.value.unavailable || !same(r.args, expected)) return;
  }
  if (table) return tableAnswer(table, receipts[0].value);
  const field = (name, key) => receipts.find(r => r.name === name)?.value[key];
  if (link?.required?.some(([name, key, value]) => field(name, key) !== value)) return;
  const values = (link?.result ?? [[first, dialog.result]]).map(([name, key]) => field(name, key));
  if (values.length && values.every(present)) return values.join(',');
}
