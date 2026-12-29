import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { mkdirSync, writeFileSync } from 'node:fs';
import { run, read, decode } from './relay.mjs';
import * as Q from './q.mjs';
import * as R from './r-cases.mjs';
import * as N from './n-cases.mjs';
import * as P from './p-cases.mjs';
import * as G from './graph-data.mjs';
import * as forms from './graph-forms.mjs';
import { adapter } from './graph-data-sdk.mjs';
import { continuation } from './n-cases-report.mjs';
import { challengeRows } from './challenges.mjs';
import { collect } from './analyze-g1.mjs';
import { report } from './stats.mjs';
export const panels = {
  dev: ['dev', 'gpt-6-luna'],
  confirm: ['confirm', 'gpt-6-luna'],
  terra: ['confirm', 'gpt-6.1-terra'],
};
const families = { Q, R, N, P, G: { ...G, arms: [...forms.arms, 'G70', 'G71', 'G72'], adapter } };
function hash(id) {
  return createHash('sha256')
    .update('606/' + id)
    .digest('hex');
}
export function jobs(name) {
  const [split, model] = panels[name];
  const jobs = [];
  for (const [family, suite] of Object.entries(families)) {
    for (const c of suite.cases(split))
      for (const arm of suite.arms)
        for (const rep of [1, 2, 3]) {
          const panel = family === 'G' ? arm.slice(0, 2) : family;
          const standalone = family === 'G' && panel !== 'G7';
          const baseline = standalone ? forms.baseline(arm) : arm === 'Ncontinued' ? arm : panel + '0';
          const id = [name, c.id, arm, rep].join('/');
          jobs.push({
            id,
            model,
            split,
            panel,
            arm,
            baseline,
            rep,
            case: c,
            adapter: standalone ? null : suite.adapter,
            block: hash(panel + '/' + c.id + '/' + rep),
            order: hash(id),
          });
        }
  }
  return jobs.sort((a, b) => a.rep - b.rep || a.block.localeCompare(b.block) || a.order.localeCompare(b.order));
}

export function smoke(queue) {
  const first = new Map();
  return queue.filter(j => {
    if (!first.has(j.panel)) first.set(j.panel, j.block);
    return first.get(j.panel) === j.block;
  });
}

export async function complete(job, send, sdk) {
  if (job.adapter) return sdk.execute(job, send);
  const start = performance.now();
  const { gold, ...publicCase } = job.case;
  const request = forms.render(publicCase, job.arm);
  const localMs = performance.now() - start;
  const result = decode(await send(request));
  return { ...result, ...G.grade(job.case, result.answer), localMs, llmCalls: 1, toolCalls: 0, turns: 1 };
}
export function records(name, dir) {
  const queue = new Map(jobs(name).map(j => [j.id, j]));
  return read(join(dir, name + '.jsonl')).map(r => {
    const { case: c, model, split, panel, arm, baseline, rep } = queue.get(r.id);
    return {
      ...r,
      model,
      split,
      panel,
      arm,
      baseline,
      rep,
      caseId: c.id,
      lang: c.lang,
      domain: c.domain,
      structure: c.structure,
      task: c.task ?? c.structure,
    };
  });
}

function extraPairs(rows) {
  const result = [];
  const comparisons = [
    ['Q3', 'Q4'],
    ['Q4', 'Q5'],
    ['Q5', 'Q6'],
    ['N4', 'N6'],
    ['N6', 'N7'],
    ['N6', 'Ncalc'],
  ];
  for (let i = 0; i < 8; i++) comparisons.push(['G2' + i, 'G2' + i + 'a']);
  for (let i = 0; i < 7; i++) comparisons.push(['G5' + i, 'G5' + i + 'v']);
  for (const suffix of ['', 'v'])
    for (const [a, b] of [
      ['G51', 'G53'],
      ['G54', 'G55'],
    ]) {
      comparisons.push([a + suffix, b + suffix]);
    }
  for (const [a, b] of comparisons)
    for (const r of rows) {
      if (r.arm === a || r.arm === b) result.push({ ...r, panel: a + '/' + b, baseline: a });
    }
  return result;
}

export function summarize(dir) {
  const rows = Object.keys(panels).flatMap(name => records(name, dir));
  const g1 = collect(dir);
  continuation(rows, dir);
  const challenge = challengeRows(
    dir,
    g1.filter(r => r.panel === 'original'),
    g1.filter(r => r.panel === 'localized'),
  );
  report([...g1, ...challenge, ...rows, ...extraPairs(rows)], dir);
  const failures = new Map();
  for (const r of [...g1.filter(r => !r.panel.includes('/')), ...rows]) {
    const key = [r.model, r.panel, r.arm, r.split].join('/');
    if (!r.success && !failures.has(key)) failures.set(key, [r.id, r.answer, r.status]);
  }
  writeFileSync(join(dir, 'examples.json'), JSON.stringify(Object.fromEntries(failures), null, 2) + '\n');
}

if (import.meta.main) {
  const [, , mode, dir] = process.argv;
  if (mode === 'plan') {
    for (const name of Object.keys(panels)) {
      const queue = jobs(name);
      console.log(name, queue.length, 'trials', smoke(queue).length, 'smoke');
    }
  } else if (mode === 'report') summarize(dir);
  else if (mode === 'smoke' || Object.hasOwn(panels, mode)) {
    const name = mode === 'smoke' ? 'dev' : mode;
    const sdk = await import('./sdk.mjs');
    const queue = jobs(name);
    mkdirSync(dir, { recursive: true });
    await run(panels[name][1], mode === 'smoke' ? smoke(queue) : queue, join(dir, name + '.jsonl'), (job, send) =>
      complete(job, send, sdk),
    );
  } else throw Error('choose plan, smoke, dev, confirm, terra or report');
}
