// Logical task costs include failed trials.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const dimensions = ['lang', 'domain', 'task', 'structure'];
const counters = ['inputTokens', 'outputTokens', 'cached', 'reasoning', 'llmCalls', 'toolCalls', 'turns', 'localMs'];
const flags = ['success', 'hold', 'expectedHold', 'unsupported'];
function sum(xs) {
  return xs.reduce((a, b) => a + b, 0);
}
function mean(xs) {
  return sum(xs) / xs.length;
}
function sorted(xs) {
  return xs.sort((a, b) => a - b);
}
function count(rows, predicate) {
  return rows.filter(predicate).length;
}
function total(r) {
  return r.inputTokens + r.outputTokens;
}

function summarize(rows) {
  const success = count(rows, r => r.success);
  const times = sorted(rows.map(r => r.ms));
  const tokens = sum(rows.map(total));
  const n = times.length;
  const summary = {
    trials: n,
    cases: new Set(rows.map(r => r.caseId)).size,
    structures: new Set(rows.map(r => r.structure)).size,
    success,
    successPct: (100 * success) / n,
    failed: n - success,
    correctAnswers: count(rows, r => r.success && !r.hold),
    wrongAnswers: count(rows, r => !r.success && !r.hold),
    correctHolds: count(rows, r => r.success && r.hold),
    excessiveHolds: count(rows, r => r.hold && !r.expectedHold),
    unsupported: count(rows, r => r.unsupported),
    totalTokens: tokens,
    tokensPerSuccess: success ? tokens / success : null,
    ms50: (times[Math.floor((n - 1) / 2)] + times[Math.floor(n / 2)]) / 2,
    ms95: times[Math.ceil(0.95 * n) - 1],
  };
  for (const key of counters) {
    const values = rows.map(r => r[key]);
    summary[key] = values.every(Number.isFinite) ? sum(values) : null;
  }
  return summary;
}

// Average repeats within case before averaging cases within structure.
function clusterMeans(pairs) {
  const clusters = Map.groupBy(pairs, ([r]) => r.structure);
  return [...clusters.keys()].sort().map(key => {
    const cases = [...Map.groupBy(clusters.get(key), ([r]) => r.caseId).values()];
    const delta = fn => mean(cases.map(reps => mean(reps.map(([r, b]) => fn(r) - fn(b)))));
    return [delta(r => 100 * r.success), delta(total), delta(r => r.ms)];
  });
}

export function intervals(pairs) {
  const clusters = clusterMeans(pairs);
  const samples = [[], [], []];
  let seed = 606;
  if (clusters.length >= 2) {
    for (let i = 0; i < 4000; i++) {
      const draw = [0, 0, 0];
      for (let j = 0; j < clusters.length; j++) {
        seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
        const row = clusters[Math.floor((seed / 2 ** 32) * clusters.length)];
        for (let k = 0; k < draw.length; k++) draw[k] += row[k];
      }
      draw.forEach((v, k) => samples[k].push(v / clusters.length));
    }
  }
  const result = { clusters: clusters.length };
  for (const [i, metric] of ['clusterPP', 'clusterTokens', 'clusterMs'].entries()) {
    const values = sorted(samples[i]);
    result[metric] = clusters.length ? mean(clusters.map(c => c[i])) : null;
    result[metric + 'Lo'] = values[99] ?? null;
    result[metric + 'Hi'] = values[3899] ?? null;
  }
  return result;
}

function comparison(pairs) {
  const result = { pairs: pairs.length, ...intervals(pairs) };
  if (!pairs.length) return result;
  const a = summarize(pairs.map(([r]) => r));
  const b = summarize(pairs.map(([, r]) => r));
  const comparable = pairs.filter(([r, base]) => typeof r.answer === 'string' && typeof base.answer === 'string');
  const changed = count(comparable, ([r, base]) => r.answer.trim() !== base.answer.trim());
  return {
    ...result,
    cases: a.cases,
    basePct: b.successPct,
    armPct: a.successPct,
    pp: a.successPct - b.successPct,
    gain: count(pairs, ([r, base]) => r.success && !base.success),
    loss: count(pairs, ([r, base]) => !r.success && base.success),
    newUnsupported: count(pairs, ([r, base]) => r.unsupported && !base.unsupported),
    comparable: comparable.length,
    changed,
    changedPct: comparable.length ? (100 * changed) / comparable.length : null,
    inputDelta: a.inputTokens - b.inputTokens,
    outputDelta: a.outputTokens - b.outputTokens,
    totalDelta: a.totalTokens - b.totalTokens,
    ms50Delta: a.ms50 - b.ms50,
    ms95Delta: a.ms95 - b.ms95,
  };
}

function csvCell(value) {
  if (value == null) return '';
  if (typeof value === 'number') return String(Number(value.toFixed(6)));
  const text = String(value);
  return /[",\r\n]/u.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text;
}

export function save(dir, name, records) {
  const keys = [...new Set(records.flatMap(Object.keys))];
  const lines = records.map(r => keys.map(k => csvCell(r[k])).join(','));
  writeFileSync(join(dir, name + '.csv'), [keys.join(','), ...lines].join('\n') + '\n');
}

function identity(row) {
  return JSON.stringify([row.caseId, row.rep]);
}
const identifiers = ['model', 'split', 'panel', 'arm', 'structure', 'caseId', 'rep'];

function extraMetrics(trials) {
  const standard = new Set([...identifiers, ...dimensions, ...flags, ...counters, 'ms', 'answer', 'id', 'baseline']);
  const data = new Map();
  for (const trial of trials) {
    for (const [key, value] of Object.entries({ ...trial, ...trial.metrics })) {
      if (standard.has(key) || (typeof value !== 'boolean' && !Number.isFinite(value))) continue;
      if (!data.has(key)) data.set(key, []);
      data.get(key).push(Number(value));
    }
  }
  return [...data].map(([metric, values]) => ({ metric, n: values.length, sum: sum(values), mean: mean(values) }));
}

export function report(rows, dir) {
  const arms = [],
    breakdown = [],
    paired = [],
    metrics = [];
  for (const r of rows) {
    for (const key of identifiers) assert.ok(r[key] != null, key);
    for (const key of flags) assert.equal(typeof r[key], 'boolean', key);
    for (const key of ['inputTokens', 'outputTokens', 'ms']) assert.ok(Number.isFinite(r[key]) && r[key] >= 0, key);
  }
  const panels = Map.groupBy(rows, r => JSON.stringify([r.model, r.split, r.panel]));
  for (const group of panels.values()) {
    const byArm = Map.groupBy(group, r => r.arm);
    for (const [arm, trials] of byArm) {
      const { model, split, panel, baseline } = trials[0];
      const info = { model, split, panel, arm };
      assert.equal(new Set(trials.map(identity)).size, trials.length, 'duplicate trial for ' + arm);
      assert.ok(
        trials.every(r => r.baseline === baseline),
        'mixed baseline for ' + arm,
      );
      arms.push({ ...info, ...summarize(trials) });
      for (const field of dimensions) {
        for (const [value, subset] of Map.groupBy(trials, r => r[field])) {
          if (value != null) breakdown.push({ ...info, field, value, ...summarize(subset) });
        }
      }
      for (const metric of extraMetrics(trials)) metrics.push({ ...info, ...metric });
      if (arm === baseline || !baseline) continue;
      const control = new Map((byArm.get(baseline) ?? []).map(r => [identity(r), r]));
      const pairs = [];
      for (const r of trials) {
        const b = control.get(identity(r));
        if (!b) continue;
        for (const field of [...dimensions, 'expectedHold'])
          assert.equal(r[field], b[field], 'pair mismatch in ' + field);
        pairs.push([r, b]);
      }
      const match = {
        ...info,
        baseline,
        missingControl: trials.length - pairs.length,
        missingArm: control.size - pairs.length,
      };
      paired.push({ ...match, subset: 'all', ...comparison(pairs) });
      if (/^(G|original|localized)/u.test(panel)) {
        const close = pairs.filter(([r, b]) => Math.abs(r.inputTokens - b.inputTokens) <= 0.05 * b.inputTokens);
        paired.push({ ...match, subset: 'inputWithin5Pct', ...comparison(close) });
      }
    }
  }
  const tables = { arms, paired, breakdown, metrics };
  mkdirSync(dir, { recursive: true });
  for (const [name, records] of Object.entries(tables)) save(dir, name, records);
  return tables;
}
