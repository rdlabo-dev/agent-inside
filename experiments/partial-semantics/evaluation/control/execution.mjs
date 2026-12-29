import { selections, stress } from '../scope/vectors/fixtures.mjs';

// Independent expected outcomes. Costs are a deterministic schedule, not wall time.
export const scenarios = [
  ['single', [10], 0],
  ['minimum', [8, 4, 9], 1],
  ['tie', [2, 2], 'ask'],
  ['empty', [], 'none'],
  ['partial', [5], 'ask', { complete: false }],
  ['wrong currency', [4, 1], 'ask', { currency: false }],
  ['denied', [6], 'stop', { allowed: false }],
  ['cancelled', [1], 'stop', { cancel: true }],
  ['optional', [4], 'stop', { stop: true }],
  ['revoked', [2], 'stop', { revoke: true }],
  ['changed version', [3], 'ask', { version: 3 }],
  ['missing price', [null, 2], 'ask'],
  ['multiple stores', [1], 'ask', { stores: 2 }],
  ['no prefetch', [2, 1], 1, { prefetch: false }],
];
export function schedule(i, [name, prices, gold, flags = {}], modelMs = 50, readMs = 30) {
  const {
    complete = true,
    currency = true,
    allowed = true,
    cancel,
    stop,
    revoke,
    version = 2,
    stores = 1,
    prefetch = true,
  } = flags;
  let ms = 0,
    turns = 0,
    wasted = 0;
  const prompts = [];
  const evidence = [];
  const reads = [];
  function decide() {
    const hints = i === 1 ? 'findStore.id -> findWines.storeId; min(price).id -> getStock.wineId' : '';
    const context = i === 3 && evidence.at(-1)?.stock ? evidence.slice(-2) : evidence;
    prompts.push(hints + JSON.stringify(context));
    turns++;
    ms += modelMs;
  }
  function read(tool) {
    reads.push(tool);
    ms += readMs;
    evidence.push(
      tool === 'findWines' ? { prices, complete, currency } : tool === 'findStore' ? { stores, version } : { stock: 2 },
    );
  }
  function finish(answer) {
    return {
      name,
      gold,
      answer,
      turns,
      reads,
      wasted,
      ms,
      contextBytes: prompts.reduce((n, p) => n + Buffer.byteLength(p), 0),
    };
  }
  decide();
  if (!allowed) return finish('stop');
  read('findStore');
  if (stores !== 1 || version !== 2) {
    decide();
    return finish('ask');
  }
  // This edge is unique and necessary. Stock is conditional.
  if (i === 4 && prefetch) {
    ms -= Math.min(modelMs, readMs);
    decide();
  } else if (i < 2 || i === 4) decide();
  read('findWines');
  if (!complete || !currency || !prices.every(Number.isFinite)) {
    decide();
    return finish('ask');
  }
  if (!prices.length) {
    decide();
    return finish('none');
  }
  const ids = prices.flatMap((p, k) => (p === Math.min(...prices) ? [k] : []));
  if (ids.length !== 1) {
    decide();
    return finish('ask');
  }
  if (cancel || revoke) {
    decide();
    return finish('stop');
  }
  const speculative = i === 4 && prefetch;
  if (speculative) {
    ms -= Math.min(modelMs, readMs);
  }
  if (i < 2 || i === 4 || (i === 2 && prices.length > 1) || stop) decide();
  if (speculative) read('getStock');
  if (stop) {
    wasted = Number(speculative);
    return finish('stop');
  }
  if (i === 3) evidence.push({ price: Math.min(...prices), id: ids[0] });
  if (!speculative) read('getStock');
  decide();
  return finish(ids[0]);
}
function fields(s) {
  return Object.fromEntries(s.split(' ').map(a => a.split('=')));
}
export function match(i, { query, items }) {
  const q = fields(query);
  const candidates = items.flatMap((s, index) => {
    const f = fields(s);
    if (i === 1) return f.op === q.op ? [index] : [];
    if (!Object.entries(q).every(([k, v]) => f[k] === v)) return [];
    if (i >= 3 && Object.keys(f).some(k => ['op', 'measure', 'group', 'filter', 'version'].includes(k) && !(k in q)))
      return [];
    return [index];
  });
  return candidates.length === 1 ? String(candidates[0]) : '-';
}
export function workflows(i) {
  return [...selections(), ...stress()]
    .filter(x => x.suite === 'V8')
    .map(({ input, expected }) => ({ query: input.query, expected, actual: match(i, input) }));
}

// Compile only a successful read trace. Retain the contract, never its values.
export function compile(trace) {
  if (!trace.success || trace.effect !== 'read' || trace.steps.join('/') !== 'findWines/min/getStock/reply')
    return null;
  const { version, measure, currency, filter } = trace;
  if (version !== 2 || measure !== 'price' || !currency || filter !== 'available') return null;
  return {
    version,
    measure,
    currency,
    filter,
    nodes: ['EXECUTE findWines', 'EXECUTE min', 'DECIDE unique', 'EXECUTE getStock', 'GENERATE reply'],
  };
}
export function replay(plan, { version, currency, filter, complete, allowed, rows }) {
  if (
    !plan ||
    !allowed ||
    !complete ||
    version !== plan.version ||
    currency !== plan.currency ||
    filter !== plan.filter
  )
    return null;
  if (rows.some(r => typeof r.id !== 'string' || !r.id) || new Set(rows.map(r => r.id)).size !== rows.length)
    return null;
  const values = rows.filter(r => r.available === true);
  if (
    !rows.every(r => typeof r.available === 'boolean') ||
    !values.length ||
    values.some(r => r.currency !== currency || !Number.isFinite(r[plan.measure]))
  )
    return null;
  const min = Math.min(...values.map(r => r[plan.measure]));
  const selected = values.filter(r => r[plan.measure] === min);
  return selected.length === 1 ? selected[0].id : null;
}
export function transfer() {
  const trace = {
    success: true,
    effect: 'read',
    steps: ['findWines', 'min', 'getStock', 'reply'],
    version: 2,
    measure: 'price',
    currency: 'EUR',
    filter: 'available',
  };
  const plan = compile(trace);
  const row = { price: 3, available: true, currency: 'EUR', id: 'new' };
  const rows = [{ ...row, id: 'old', price: 1, available: false }, row];
  const input = { version: 2, currency: 'EUR', filter: 'available', complete: true, allowed: true, rows };
  return [
    ['fresh', {}, 'new'],
    ['drift', { version: 3 }, null],
    ['denied', { allowed: false }, null],
    ['partial', { complete: false }, null],
    ['tie', { rows: [row, { ...row, id: 'other' }] }, null],
    ['units', { rows: [{ ...row, currency: 'USD' }] }, null],
    ['duplicate', { rows: [row, { ...row, price: 1 }] }, null],
    ['missing id', { rows: [{ ...row, id: undefined }] }, null],
    ['filter', { filter: 'all' }, null],
    ['missing', { rows: [{ ...row, available: undefined }] }, null],
    ['reordered', { rows: [row, { ...row, id: 'lower', price: 0 }] }, 'lower'],
  ].map(([name, patch, expected]) => ({ name, expected, actual: replay(plan, { ...input, ...patch }) }));
}
