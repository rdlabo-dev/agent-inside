import { readFileSync } from 'node:fs';

function rate(value, count, total) {
  return value == null ? '—' : count + '/' + total + ' (' + (100 * value).toFixed(1) + '%)';
}

function table(header, rows) {
  const line = cells => console.log('| ' + cells.map(v => v ?? '—').join(' | ') + ' |');
  line(header);
  line(header.map((_, i) => (i ? '---:' : '---')));
  for (const row of rows) line(row);
  console.log('');
}

for (const path of process.argv.slice(2)) {
  const report = JSON.parse(readFileSync(path, 'utf8'));
  if (report.source === 'recorded-replay') {
    console.log(
      '### Recorded replay · ' +
        report.rows.length +
        ' turns · ' +
        report.candidates.length +
        ' candidate scenarios · 0 paid calls\n',
    );
    const measured = report.rows.filter(r => r.status !== 'changed' && r.status !== 'missing').length;
    console.log(`Comparable turns: ${measured}/${report.rows.length}. Changed and missing turns are unmeasured.\n`);
    if (!measured) console.log('**No regression assessment possible from this recording.**\n');
    table(['Status', 'Turns'], Object.entries(report.counts));
    const differences = report.rows.filter(r => r.status !== 'unchanged');
    if (differences.length)
      table(
        ['Suite', 'Case', 'Mode', 'Trial', 'Status', 'First difference', 'Reason'],
        differences.map(r => [r.suite, r.caseId, r.mode, r.trial, r.status, r.stage, r.reason]),
      );
    continue;
  }
  const { suite, source, trials, attempts, summary, impact } = report;
  console.log(`### ${suite} · ${source} · ${trials} trial(s) · ${attempts} model calls\n`);
  if (report.selection)
    console.log(`Selected scenarios only · ${report.selection.selected}/${report.selection.total} in this suite.\n`);
  if (source === 'scripted-replay') console.log('Synthetic outcomes and tokens. Use only to verify the evaluation.\n');
  table(
    [
      'Mode',
      'Success',
      'pass^' + trials,
      'Errors',
      'Extra reads',
      'Step limit',
      'Judged',
      'False reject',
      'False accept',
      'Calls',
      'Tokens',
      'Tokens/success',
      'USD/success',
      'p50 ms',
      'p95 ms',
    ],
    summary.map(s => [
      s.mode,
      Math.round(s.completion * s.n) + '/' + s.n,
      (s.allTrialsPassed * 100).toFixed(1) + '%',
      s.errors,
      s.extraCalls,
      s.stepLimitRate == null ? null : (100 * s.stepLimitRate).toFixed(1) + '%',
      s.judged,
      s.falseRejects,
      s.falseAccepts,
      s.modelCalls,
      s.tokens,
      s.tokensPerSuccess?.toFixed(1),
      s.costPerSuccess?.toFixed(6),
      s.p50ms,
      s.p95ms,
    ]),
  );
  table(
    [
      'From → to',
      'Maintained',
      'Unresolved',
      'Helpfulness',
      'Harmfulness',
      'Net pp',
      'Δ calls',
      'Δ tokens',
      'Δ USD',
      'Δ tokens/net win',
      'Δ USD/net win',
    ],
    impact.map(d => [
      d.from + ' → ' + d.to,
      d.maintained,
      d.unresolved,
      rate(d.helpfulness, d.improved.length, d.n - d.baselineSuccesses),
      rate(d.harmfulness, d.regressed.length, d.baselineSuccesses),
      d.netPercentagePoints.toFixed(1),
      d.modelCalls,
      d.tokens,
      d.cost?.toFixed(6),
      d.extraTokensPerNetSuccess?.toFixed(1),
      d.extraCostPerNetSuccess?.toFixed(6),
    ]),
  );
}
