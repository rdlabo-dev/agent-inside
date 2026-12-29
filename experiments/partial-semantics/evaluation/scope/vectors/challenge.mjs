import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { live, projectionCases, trials } from './live.mjs';
import { objections } from './objections.mjs';
import { closure, projectIds, rank } from './run.mjs';

export function projections(input, controls = false) {
  const { items, query } = input;
  const full = items.map((_, i) => i);
  const { direct, directLinks, top2CheckedLinks, typed2 } = projectIds(input);
  const methods = { full, direct, directLinks, top2CheckedLinks };
  if (controls) {
    methods.nearestLinks = closure(typed2, items);
    methods.directFirst = [...new Set([...direct, ...directLinks, ...full])];
    methods.rankedFull = rank(
      query,
      items.map(item => item.features),
      true,
      false,
    ).map(r => r.id);
  }
  for (const method of Object.keys(methods)) {
    if (!methods[method].length) methods[method] = full;
  }
  return methods;
}

function* withIds({ panel, suite, id, input, question, required }, controls = panel === 'challenge') {
  const block = panel === 'challenge' ? 'challenge' : 'ids';
  const key = i => 'r' + i;
  const target = required.map(key);
  for (const [method, ids] of Object.entries(projections(input, controls))) {
    const records = ids.map(key);
    const prompt = [
      'Use only the supplied records. Do not use tools.',
      'Each record is an [ID, text] pair. Answer with a JSON array of ID strings for exactly the requested current facts.',
      'Include available partial answers. Exclude unrelated, superseded and rejected facts. Return [] if unknown.',
      question,
      JSON.stringify(ids.map(i => [key(i), input.items[i].text])),
    ].join('\n');
    yield { block, panel, suite, id, method, prompt, records, target };
  }
}

export function* cells() {
  for (const trial of trials()) yield { block: 'repeat', ...trial };
  for (const example of projectionCases()) yield* withIds(example);
  for (const example of objections()) yield* withIds(example);
}

// Identical prompts share a single draw, even between padding variants.
// The digest fixes execution order without consulting methods or labels.
export function jobs(planned = cells()) {
  const calls = new Map();
  for (const { prompt, target, records, ...cell } of planned) {
    const key = createHash('sha256').update(prompt).digest('hex');
    if (!calls.has(key)) calls.set(key, { key, prompt, records, target, cells: [] });
    const call = calls.get(key);
    if (call.prompt !== prompt || JSON.stringify([call.records, call.target]) !== JSON.stringify([records, target])) {
      throw Error('Inconsistent shared prompt');
    }
    call.cells.push(cell);
  }
  return [...calls.values()].sort((a, b) => a.key.localeCompare(b.key));
}

// Exploratory completion of the original ID panel. Reuse every frozen draw.
export function controlPlan() {
  const all = jobs([...projectionCases()].flatMap(example => [...withIds(example, true)]));
  const frozen = new Set(jobs().map(r => r.key));
  return { all, additional: all.filter(r => !frozen.has(r.key)) };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [, , action, path] = process.argv;
  if (action === 'live' && path) await live(path, jobs());
  else if (action === 'controls' && path) await live(path, controlPlan().additional);
  else if (action === 'plan' || action === 'control-plan') {
    for (const { key, prompt, cells } of action === 'plan' ? jobs() : controlPlan().all) {
      console.log(JSON.stringify({ key, prompt, cells }));
    }
  } else {
    for (const [block, group] of Map.groupBy(jobs(), job => job.cells[0].block)) {
      console.log(block, group.length, 'calls for', group.flatMap(job => job.cells).length, 'conditions');
    }
  }
}
