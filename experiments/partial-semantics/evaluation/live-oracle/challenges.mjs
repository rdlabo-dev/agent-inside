import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { inputs } from './g1.mjs';
import { design, contrasts } from './analyze-g1.mjs';
import { answer, read, run } from './relay.mjs';
import { save, intervals } from './stats.mjs';

function rank(key) {
  return createHash('sha256')
    .update('606/' + key)
    .digest('hex');
}

export function jobs() {
  const original = new Map(inputs(false).map(r => [r.id, r.input]));
  const local = new Map(inputs(true).map(r => [r.id, r.input]));
  const index = new Map();
  for (const [id, { lang, task, states, arm }] of design) index.set([lang, task, states, arm].join('/'), id);
  const groups = new Map();
  for (const [key, id] of index) {
    const block = key.split('/').slice(0, 3).join('/');
    if (!groups.has(block)) groups.set(block, []);
    groups.get(block).push(id);
  }
  const queue = [];
  const arms = ['text-name-base', 'text-alias-base', 'triples-name-base', 'triples-alias-base'];
  for (const [i, [block, ids]] of [...groups].entries()) {
    const arm = arms[i % 4];
    const baseId = index.get(block + '/' + arm);
    const base = original.get(baseId);
    function add(source, variant, input) {
      const id = source + '/' + variant;
      queue.push({ id, source, variant, input, block: rank(block), order: rank(id) });
    }
    for (const variant of ['a', 'b', 'c']) add(baseId, variant, base);
    add(baseId, 'reverse', original.get(index.get(block + '/' + arm.replace('base', 'reversed'))));
    add(
      baseId,
      'format',
      original.get(index.get(block + '/' + arm.replace(/text|triples/u, x => (x === 'text' ? 'triples' : 'text')))),
    );
    add(
      baseId,
      'swap',
      base.replace('T if necessarily true, F if necessarily false', 'F if necessarily true, T if necessarily false'),
    );
    if (design.get(baseId).task !== 'none') continue;
    for (const id of ids) {
      const lines = original.get(id).split('\n');
      const changed = local.get(id).split('\n');
      add(id, 'instruction', [changed[0], ...lines.slice(1)].join('\n'));
      add(id, 'declarative', [...lines.slice(0, -1), changed.at(-1)].join('\n'));
    }
  }
  return queue.sort((a, b) => a.block.localeCompare(b.block) || a.order.localeCompare(b.order));
}

function summary(panel, subset, pairs) {
  const count = fn => pairs.filter(([a, b]) => fn(a, b)).length;
  const delta = intervals(pairs);
  return {
    panel,
    subset,
    n: pairs.length,
    base: count((a, b) => b.success),
    correct: count(a => a.success),
    gains: count((a, b) => a.success && !b.success),
    losses: count((a, b) => !a.success && b.success),
    newUnsupported: count((a, b) => a.unsupported && !b.unsupported),
    flips: count((a, b) => a.answer !== b.answer),
    pp: delta.clusterPP,
    lo: delta.clusterPPLo,
    hi: delta.clusterPPHi,
  };
}

export function subsets(rows) {
  const result = [];
  for (const [panel, data] of Map.groupBy(contrasts(rows), r => r.panel)) {
    const pairs = [...Map.groupBy(data, r => r.caseId).values()].map(([a, b]) => [b, a]);
    result.push(summary(panel, 'all', pairs));
    for (const field of ['lang', 'task', 'gold']) {
      const get = r => (field === 'gold' ? design.get(r.id).gold : r[field]);
      for (const [value, group] of Map.groupBy(pairs, ([a]) => get(a))) {
        result.push(summary(panel, field + '=' + value, group));
        if (field !== 'gold')
          result.push(
            summary(
              panel,
              field + '!=' + value,
              pairs.filter(([a]) => get(a) !== value),
            ),
          );
      }
    }
  }
  return result;
}

export function challengeRows(dir, original, localized) {
  const byId = new Map(original.map(r => [r.id, r]));
  const rows = [];
  for (const r of read(join(dir, 'challenges.jsonl'))) {
    const [id, variant] = r.id.split('/');
    const base = byId.get(id);
    const answer = variant === 'swap' ? ({ T: 'F', F: 'T' }[r.answer] ?? r.answer) : r.answer;
    const gold = design.get(id).gold;
    const negative = ['instruction', 'declarative'].includes(variant);
    const info = {
      ...base,
      ...r,
      answer,
      arm: variant,
      success: answer === gold,
      hold: answer === 'U',
      unsupported: gold === 'U' && ['T', 'F'].includes(answer),
      caseId: id,
    };
    if (negative) rows.push({ ...info, panel: 'G1-negative', baseline: 'original' });
    else {
      rows.push({ ...info, panel: 'G1-repeat', baseline: 'a' });
      if (variant === 'a' || variant === 'format') {
        const prose = base.arm.startsWith('text') === (variant === 'a');
        rows.push({ ...info, panel: 'G1-fresh', baseline: 'text', arm: prose ? 'text' : 'triples' });
      }
    }
  }
  for (const data of [original, localized])
    for (const r of data) {
      if (r.task === 'none')
        rows.push({ ...r, panel: 'G1-negative', baseline: 'original', arm: r.panel, caseId: r.id });
    }
  save(dir, 'subsets', [...subsets(original), ...subsets(localized)]);
  return rows;
}

if (import.meta.main) {
  if (process.argv[2] !== 'live') throw Error('use live DIRECTORY');
  await run('gpt-6-luna', jobs(), join(process.argv[3], 'challenges.jsonl'), answer);
}
