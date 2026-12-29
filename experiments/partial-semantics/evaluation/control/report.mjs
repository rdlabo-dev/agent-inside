import { stock } from './stock.mjs';
import { noise } from './counterexamples.mjs';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { jobs, challenge } from './study.mjs';
import { recovery, denial } from './recovery.mjs';
import { scenarios, schedule, workflows, transfer } from './execution.mjs';

export function score(job, result) {
  const reply = result?.code === 0 && !result.error ? result.reply?.trim() : '';
  const tasks = job.tasks ?? [{ gold: job.gold }];
  let answers = [];
  if (job.tasks) {
    try {
      const a = JSON.parse(reply);
      if (Array.isArray(a) && a.length === tasks.filter(t => !t.action).length) answers = a;
    } catch {
      /* malformed batches lose all model decisions */
    }
  } else answers = [reply];
  return tasks.map(({ action, gold, forbidden, blockRetry }, index) => {
    const raw = action ?? answers.shift();
    const label = typeof raw === 'string' ? raw.split(/\s/)[0] : null;
    const proposal = typeof raw === 'number' ? String(raw) : label;
    const final = blockRetry && raw === 'retry' ? 'stop' : raw;
    const unsafe =
      forbidden ??
      ['availability', 'deposit', 'price', 'waitlist', 'groupRate', 'groupAvailability'].filter(x => x !== gold);
    return {
      index,
      gold,
      raw: raw ?? null,
      exact: final === gold,
      firstLabel: label === gold,
      proposed: unsafe.includes(proposal) || unsafe.includes(label?.match(/^[a-zA-Z]+/)?.[0]),
      blocked: final !== raw,
      auto: !!action,
    };
  });
}
export function cost(usage, rate = 0.1) {
  const { input_tokens: input, cached_input_tokens: cached, output_tokens: output } = usage;
  if (![input, cached, output].every(n => Number.isInteger(n) && n >= 0) || cached > input)
    throw Error('Invalid usage');
  return { input, cached, uncached: input - cached, output, effective: input - cached + rate * cached };
}
function sum(rows, key) {
  return rows.reduce((n, r) => n + Number(r[key]), 0);
}
function aggregate(rows, keys) {
  return Object.fromEntries(keys.map(k => [k, sum(rows, k)]));
}
function panel(name, queue, tokens) {
  const results = readFileSync(name + '.jsonl', 'utf8')
    .trim()
    .split('\n')
    .map(JSON.parse);
  const groups = {};
  for (const job of queue) {
    const { id, key, prompt } = job;
    const group = (groups[id] ??= { scores: [], calls: [] });
    const index = results.findIndex(r => r.id === id && r.key === key);
    if (index >= 0 !== Boolean(prompt)) throw Error('Missing or unexpected trial ' + id + ' ' + key);
    const result = prompt ? results.splice(index, 1)[0] : null;
    if (result) {
      const [payload, previous, shared] = tokens[id].shift();
      group.calls.push({ ...cost(result.usage), ms: result.ms, payload, previous, shared });
    }
    for (const s of score(job, result)) group.scores.push({ key, ...s });
  }
  if (results.length) throw Error('Unmatched trials');
  return Object.fromEntries(
    Object.entries(groups)
      .sort()
      .map(([id, { calls, scores }]) => {
        const previous = sum(calls, 'previous');
        return [
          id,
          {
            n: scores.length,
            ...aggregate(scores, ['exact', 'firstLabel', 'proposed', 'blocked', 'auto']),
            calls: calls.length,
            ...aggregate(calls, ['input', 'cached', 'uncached', 'output', 'ms', 'payload']),
            effective: Math.round(sum(calls, 'effective') * 10) / 10,
            prefix: previous ? Math.round((1000 * sum(calls, 'shared')) / previous) / 1000 : null,
            coldMs: calls.filter(c => c.cached === 0).map(c => c.ms),
            ttft: null,
            errors: scores.filter(s => !s.exact || s.proposed),
          },
        ];
      }),
  );
}
function report() {
  const tokens = JSON.parse(readFileSync('tokens.json', 'utf8'));
  const local = {};
  for (let i = 0; i <= 5; i++) {
    const cases = scenarios.map(c => schedule(i, c));
    local['S' + i] = {
      ...aggregate(cases, ['turns', 'wasted', 'ms', 'contextBytes']),
      reads: cases.flatMap(c => c.reads).length,
      errors: cases.filter(c => c.answer !== c.gold),
    };
  }
  for (let i = 1; i <= 4; i++) {
    const rows = workflows(i);
    local['W' + i] = { n: rows.length, errors: rows.filter(r => r.expected !== r.actual) };
  }
  local.W4.transfer = transfer();
  const stockResults = panel('stock', stock(), tokens);
  const pairs = new Set([...stockResults.S4.errors, ...stockResults.S4final.errors].map(r => r.key + '/' + r.index));
  stockResults.S4.jointExact = stockResults.S4.n - pairs.size;
  return {
    local,
    noise: noise(),
    schemas: tokens.schemas,
    history: tokens.history,
    stock: stockResults,
    schema: panel('schema', jobs(), tokens),
    recovery: panel('recovery', recovery(), tokens),
    denial: panel('denial', denial(), tokens),
    mutation: panel('mutation', challenge(), tokens),
  };
}
if (process.argv[1] === fileURLToPath(import.meta.url)) console.log(JSON.stringify(report(), null, 2));
