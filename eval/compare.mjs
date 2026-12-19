import { openRouter } from '@agent-inside/core/openrouter';
import { recorder, differential, modesFor } from './recording.mjs';
import { scenarios, seed } from './experiments.mjs';
import { measure, quickModes, limits } from './measure.mjs';
import { impact, summarize } from './impact.mjs';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { ids as replayIds } from './replay.mjs';
import { tasks, instructions } from './cases.mjs';

const {
  values: {
    live,
    diff,
    changed,
    record,
    baseline,
    'compare-review': compareReview,
    'compare-sdk': sdkOnly,
    'compare-harness': quick,
    suite,
    repeat = '1',
    'max-calls': maxCalls,
  },
} = parseArgs({
  options: {
    diff: { type: 'boolean' },
    changed: { type: 'boolean' },
    record: { type: 'string' },
    baseline: { type: 'string' },
    suite: { type: 'string' },
    repeat: { type: 'string' },
    'max-calls': { type: 'string' },
    'compare-harness': { type: 'boolean' },
    'compare-sdk': { type: 'boolean' },
    live: { type: 'boolean' },
    'compare-review': { type: 'boolean' },
  },
});
const harness = quick || suite !== undefined;
const trials = Number(repeat);
if (!Number.isSafeInteger(trials) || trials < 1 || trials > 100 || (!harness && trials !== 1))
  throw Error('Expected 1–100 harness trials');
if (quick && suite !== undefined) throw Error('Choose quick comparison or one suite');
const allSamples = suite === undefined ? tasks : scenarios(suite);
if ((diff || changed || record || baseline) && (quick || sdkOnly || compareReview))
  throw Error('Select a suite for recordings');
if (diff && (live || record || changed || trials !== 1)) throw Error('--diff is offline only');
if (baseline !== undefined && (!baseline || !suite || !(diff || changed)))
  throw Error('--baseline requires --suite with --diff or --changed');
if (record !== undefined && (!record || !suite)) throw Error('--record requires a path and --suite');
if (changed && (!live || !suite)) throw Error('--changed requires --live and --suite');
if (maxCalls !== undefined && (!Number.isSafeInteger(+maxCalls) || +maxCalls < 1)) throw Error('Invalid --max-calls');
if (live && harness && !maxCalls) throw Error('Supply --max-calls for live harness comparisons');
if (record && existsSync(record)) throw Error('Recording path already exists');
if (diff || changed) {
  const report = await differential(suite, baseline, process.env.MODEL_REASONING);
  const failed = !!(report.counts.forbidden || report.counts.regressed);
  if (diff || failed || !report.candidates.length) {
    console.log(JSON.stringify(report, null, 2));
    if (failed) process.exitCode = 1;
  } else {
    await compare(
      allSamples.filter(task => report.candidates.some(c => c.caseId === task.id)),
      report.recordedModel,
    );
  }
} else await compare(allSamples);

async function compare(samples, recordedModel) {
  let attempts = 0,
    capped = false;
  function charge() {
    if (maxCalls !== undefined && attempts >= Number(maxCalls)) {
      capped = true;
      throw Error('Model call limit reached');
    }
    attempts++;
  }
  const compareSdk = sdkOnly || harness;
  if ([compareReview, sdkOnly, harness].filter(Boolean).length > 1) throw Error('Choose one comparison per run');
  if (live && !process.env.OPENROUTER_API_KEY) throw Error('Set OPENROUTER_API_KEY for the opt-in paid evaluation');
  const comparing = compareReview || compareSdk;
  const tiers = Object.keys(replayIds);

  const connection = live
    ? openRouter(process.env.OPENROUTER_API_KEY, compareSdk ? { pricing: false } : undefined)
    : undefined;
  const ids = live
    ? Object.fromEntries(
        tiers.map(t => [
          t,
          process.env['MODEL_' + t.toUpperCase()] || (t === 'reasoning' && recordedModel) || connection.models[t],
        ]),
      )
    : replayIds;
  const modes = suite
    ? modesFor(suite)
    : harness
      ? quickModes
      : compareSdk
        ? ['sdk', 'agent-reviewed']
        : compareReview
          ? ['fixed', 'fixed-reviewed', 'auto', 'auto-reviewed']
          : ['routine', 'advanced', 'auto'];
  const capture = record ? recorder(suite, ids, live ? 'live' : 'scripted') : null;
  // Count reviewed generations separately by task difficulty. Include failed
  // attempts in spend and exclude missing verdicts from review counts.
  const stats = new Map();
  function recordSamples(usage) {
    for (const sample of usage.calls) {
      if (sample.stage !== 'generate' || !sample.model || !sample.difficulty) continue;
      const id = JSON.stringify([sample.difficulty, sample.model]);
      const row = stats.get(id) ?? { accepted: 0, attempts: 0, tokens: 0, cost: 0 };
      row.tokens += sample.tokens;
      row.cost = row.cost === null || sample.cost === undefined ? null : row.cost + sample.cost;
      if (sample.verdict) {
        row.attempts++;
        if (sample.verdict === 'accept') row.accepted++;
      }
      stats.set(id, row);
    }
  }

  const rows = [];
  const run = {
    connection,
    ids,
    recordSamples,
    chargeAttempt: charge,
    suite: suite ?? (quick ? 'quick' : sdkOnly ? 'sdk' : compareReview ? 'review' : 'routing'),
  };
  for (const [index, task] of samples.entries()) {
    const resume = task.history ? await seed(task) : null;
    for (let trial = 0; trial < trials; trial++) {
      for (let i = 0; i < modes.length; i++) {
        const mode = modes[(i + index + trial) % modes.length];
        rows.push(
          await (capture?.run ?? measure)(task, mode, { ...run, trial: trials > 1 ? trial : undefined, resume }),
        );
        if (capped) throw Error('Model call limit reached. Discarding incomplete comparisons.');
      }
    }
  }

  const summary = modes.map(mode => summarize(mode, rows, { harness, compareReview, samples, trials }));
  if (!live) {
    if (summary.some(row => !Number.isSafeInteger(row.inputTokens))) throw new Error('Missing replay input counts');
    for (const row of rows) {
      const expected = row.mode.startsWith('auto')
        ? row.calls.length > 1
          ? 'reasoning'
          : 'routine'
        : comparing
          ? 'reasoning'
          : row.mode;
      if (!suite && comparing && (row.mode.endsWith('-reviewed') && row.calls.length > 0) !== !!row.reviews.length)
        throw new Error('Unexpected review path for ' + row.id + ' in ' + row.mode);
      if (!row.models.length || row.models.some(model => model !== ids[expected]))
        throw new Error('Unexpected replay route for ' + row.id + ' in ' + row.mode);
    }
  }
  console.log(
    JSON.stringify(
      {
        source: live ? 'openrouter' : 'scripted-replay',
        pricing: compareSdk
          ? live
            ? 'USD (reported only)'
            : 'unpriced'
          : live
            ? 'USD (reported or estimated)'
            : 'synthetic',
        ids,
        ...(!comparing && { calibration: Object.fromEntries(stats) }),
        summary,
        ...(harness && {
          suite: suite ?? 'quick',
          ...(changed && { selection: { selected: samples.length, total: allSamples.length } }),
          trials,
          attempts,
          limits,
          commit: process.env.GITHUB_SHA,
          sdk: JSON.parse(readFileSync(new URL('../node_modules/ai/package.json', import.meta.url))).version,
          fixtures: createHash('sha256')
            .update(JSON.stringify([samples, instructions]))
            .digest('hex'),
          impact: impact(rows, summary),
        }),
        rows,
      },
      null,
      2,
    ),
  );
  for (const row of rows) {
    // Serial replay needs one step per distinct read plus a final answer.
    // A forced rejection can consume that last step. Keep the failure in the score.
    if (
      !live &&
      row.seen?.forced &&
      row.stepLimit &&
      row.error === 'exhausted' &&
      row.correctTools &&
      row.calls.length + row.seen.forced === limits.maxSteps
    )
      continue;
    if (row.error || (!live && !row.success && !row.stopped)) process.exitCode = 1;
  }
  if (!process.exitCode) capture?.save(record);
}
